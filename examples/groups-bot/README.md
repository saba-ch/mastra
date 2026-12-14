# Groups bot

A team bot built as an application on Groups. One group conversation is the channel. Its members are a lead agent, a worker agent and people. A bigger job becomes a task with its own thread, where the worker uses a tool and people can follow up.

## How it is built

All of the bot is in `server.ts`. The web app is in `web/src/app.tsx`.

**A person's post in the channel wakes the lead; a post in a task's thread wakes the worker.** A function router on the group. A thread's `conversation` has a `parent`:

```ts
router: ({ message, conversation }) => {
  if (message.role !== 'human') return [];
  return conversation.parent ? 'worker' : 'lead';
},
```

**The lead answers, or stays silent.** Groups drop a reply that is exactly `PASS`. The lead's instructions say when to use it.

**A bigger job becomes a task.** The lead calls `team_task_create` with a short title as `content`, a `brief` for the worker, and assignee `worker`, and posts one sentence. Groups put the task's id on that post, open a thread on it, post the brief there as its first message (`@worker Task: <brief>`), and run the worker. The task line in the channel shows the title.

**The worker uses a tool.** The agent's own step limit applies in a group turn, so a tool result reaches the reply:

```ts
const worker = new Agent({
  tools: { order_lookup: createTool({ id: 'order_lookup', inputSchema: z.object({ orderId: z.string() }), execute: ... }) },
  defaultOptions: { maxSteps: 5, activeTools: ['order_lookup'] },
  ...
});
```

**The result comes back to the channel.** After the worker's first turn Groups copy its last message into the channel, once. Later turns in the thread copy nothing; they stay in the thread.

**The worker has its own private session.** `memory: new Memory()` on each agent. Groups keep one memory thread per agent and conversation (`group:<conversation>:<handle>`).

**A person marks a task done.** `channel.updateTask({ taskId, status: 'completed' })`. Completing a task closes its thread; a later post there gets 409. The web app shows three states:

```ts
if (task.status === 'completed') return 'done';
if (task.threadId || task.status === 'in_progress') return 'working';
return 'to do';
```

**The open thread updates live.** The channel's `subscribe()` stream carries `thread.message.created` for its threads. A reply in the thread is sent with `group.getConversation(threadId).post({ content })`.

**One channel.** At start the server saves the conversation `channel` with `createConversation({ id: 'channel' })`. Saving it again is an upsert.

**One limit kept.** `activeTools: ['order_lookup']` on the worker. Groups' turn prompt tells agents to complete tasks with `team_task_update`. Without the limit the worker marks its own task done, which closes the thread, and nobody can follow up.

## What still does not fit

- **The reply box waits for the worker's first turn.** That turn runs inside the channel's exchange. A post to the thread before it ends goes through a second instance of the same thread, and the first result is lost. The parent stream does not say when a thread's agent starts or finishes, so the app shows the box only after the worker has posted.
- **The channel hears about a thread once.** A follow-up answered in the thread, and the task being done, show nothing in the channel except the task line's state.
- **The lead does not hear back.** The copy into the channel is not routed, so the lead never sees the result unless a person posts again.
- **No "waiting for a reply" state.** Tasks have `pending`, `in_progress` and `completed` only.
- **No sandbox or workspace per thread.**
- **Every person is "You".** The REST routes set the sender.
- **The tool limit is the same everywhere.** `activeTools` cannot differ between the channel and a thread.

## Run it

Needs the workspace packages `@mastra/core`, `@mastra/memory`, `@mastra/pg`, `@mastra/hono` and `@mastra/client-js` built, a Postgres database, and two variables: `DATABASE_URL` and `AI_GATEWAY_API_KEY`. Put them in `examples/groups-bot/.env` (git-ignored), or pass a second `--env-file`.

The example has its own `pnpm-workspace.yaml` and lockfile so it installs on its own, outside the monorepo workspace, linking the built packages.

```sh
cd examples/groups-bot
pnpm install
node --env-file=.env server.ts   # or: pnpm server
pnpm exec vite web               # or: pnpm web
```

The server listens on `127.0.0.1:4211` and the web app on `http://127.0.0.1:5273`. Try: "Please write a short status update for the customer about orders A-1001 and A-1002", then ask about A-1003 in the thread.
