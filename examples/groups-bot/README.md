# Groups bot

A team bot built as an application on Groups, with no change to any Mastra package. One group conversation is the channel. Its members are a lead agent, a worker agent and people. The point is to see how far Groups carry the bot as they are.

## How it is built

All of the bot is in `server.ts`. The web app is in `web/src/app.tsx`.

**Every post by a person wakes the lead.** A function router on the group:

```ts
router: ({ message }) => {
  if (message.role === 'human') return 'lead';
  if (message.sender === 'worker') return 'lead';
  return [];
},
```

**The lead answers, or stays silent.** Groups drop a reply that is exactly `PASS`. The lead's instructions say when to use it.

**A bigger job becomes a task.** The lead calls `team_task_create` with assignee `worker` and posts one sentence. Groups put the task's id on that post, open a thread on it with the lead and the worker, and run the worker there. The task gets the thread's id.

**The worker has its own private session.** `memory: new Memory()` on each agent. Groups keep one memory thread per agent and conversation (`group:<conversation>:<handle>`).

**The worker's result wakes the lead.** The second router rule wakes the lead in the thread. The lead calls `conversation_resolve` with one plain sentence, and Groups post that sentence in the channel.

**A person marks a task done.** In the web app: `channel.updateTask({ taskId, status: 'completed' })`.

**Task states.** Groups have three statuses. The web app shows four states:

```ts
if (task.status === 'completed') return 'done';
if (task.threadId && threads[task.threadId]?.resolved) return 'ready to mark done';
if (task.threadId || task.status === 'in_progress') return 'working';
return 'to do';
```

**One channel.** At start the server saves the conversation `channel` with `createConversation({ id: 'channel' })`. Saving it again is an upsert.

**Web app.** `@mastra/client-js` only: `getGroup('bot').getConversation('channel')`, `details`, `post`, `subscribe`, `listTasks`, `updateTask`. It shows the channel, a thread panel and a task list. People's posts sit on the right, agents' on the left; in a thread the worker's posts are shaded.

**Two workarounds**, each marked in `server.ts`:

- `memory.saveThread` gives a missing title a default of `''`. Without it every task thread fails on Postgres: `branch()` saves the thread with no title, and the column is NOT NULL.
- `defaultOptions.activeTools` limits the tools each agent can use. Groups' turn prompt tells agents to finish tasks with `team_task_update`. Without the limit, the worker or the lead often marks the task done itself, and the person never gets to.

## What did not fit

- **The worker gets one model step.** Every turn runs with `maxSteps: 1` (`packages/core/src/group/delivery.ts:53`). Tool results never go back to the model, so the worker can only answer in text. It has no tools and no sandbox.
- **No sandbox or workspace per thread.** Nothing in Groups gives a thread its own workspace.
- **A person cannot reply in a task thread.** Groups resolve the thread straight after the worker's turn (`conversation.ts:404`, or the lead's `conversation_resolve`). A later post there gets 409 (`packages/server/src/server/handlers/group-conversations.ts:175`). So "a reply in a thread wakes the worker" cannot happen. The router could not do it either: `RouteInput` does not say which conversation a post is in, and threads use the channel's router (`conversation.ts:311`).
- **No "waiting for a reply" state.** Only `pending`, `in_progress` and `completed` exist (`packages/core/src/storage/domains/thread-state/base.ts:14`), and `conversation_ask_human` is not offered in threads (`packages/core/src/group/tools.ts:88-95`). The app does not show this state.
- **The worker's result does not wake the lead on its own.** Groups copy it to the channel without routing it (`conversation.ts:392-403`). The router rule that wakes the lead in the thread is the workaround. If the lead replies in plain text there instead of resolving, Groups copy the lead's text to the channel under the worker's name (`conversation.ts:396-398`).
- **Every person is "You".** The REST routes hard-code the sender and the task actor (`group-conversations.ts:138, 194, 308, 405, 417`).
- **Live updates cover the channel only.** `subscribe()` carries events only while an exchange started by `/posts` or `/resume` runs, and a thread's messages go to the thread's own stream. The web app reloads the thread when the channel stream says something changed.
- **The tool limit is the same everywhere.** `activeTools` cannot differ between the channel and a thread. The lead keeps `team_task_create` in threads and relies on its instructions not to use it. With a small model (`gpt-4.1-mini`) it often made follow-up tasks inside threads. With `claude-haiku-5.5` it did not.

## Run it

Needs the workspace packages `@mastra/core`, `@mastra/memory`, `@mastra/pg`, `@mastra/hono` and `@mastra/client-js` built, a Postgres database, and two variables: `DATABASE_URL` and `AI_GATEWAY_API_KEY`. Put them in `examples/groups-bot/.env` (git-ignored), or pass a second `--env-file`.

The example has its own `pnpm-workspace.yaml` and lockfile so it installs on its own, outside the monorepo workspace, linking the built packages.

```sh
cd examples/groups-bot
pnpm install
node --env-file=.env server.ts   # or: pnpm server
pnpm exec vite web               # or: pnpm web
```

The server listens on `127.0.0.1:4211` and the web app on `http://127.0.0.1:5273`.
