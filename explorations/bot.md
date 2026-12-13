# Bot

A `Bot` is one chat channel that people post into.
A main agent reads every post and answers through a tool, or stays silent.
A job becomes a task, and each task gets its own agent session and its own sandbox.

A thread exists only on a task: it is the replies under the task's message, and a thread's id is its task's id.
In the channel a task is one line above the bot's message that starts it.

## 1. Defining and registering

```ts
import { Mastra } from '@mastra/core';
import { Bot } from '@mastra/core/bot';

const generalBot = new Bot({
  id: 'general', // the bot's id and its channel
  name: 'General', // optional; what Studio shows, the id when absent
  agent: mainAgent,
  threadAgent,
});

export const mastra = new Mastra({
  storage: new PostgresStore({ id: 'storage', connectionString: process.env.DATABASE_URL }),
  agents: { mainAgent, threadAgent },
  bots: { generalBot },
});

mastra.getBot('generalBot'); // by key
mastra.getBotById('general'); // by id, falling back to the key
mastra.listBots(); // { generalBot }
```

A bot is declared as an agent is. Its `id` is its channel on the board, and everything keyed by the bot is keyed by it: the board profile `board:client:<id>`, the memory threads `bot:<id>` and `bot:<id>:<task id>` and their resource `bot:<id>`, so the sandboxes too, the routes' `:botId`, and Studio's addresses and traces links. The key in `bots` is only the key it is registered under, as an agent's is: `getBot(key)` and `listBots()` go by the key, `getBotById(id)` by the id and then the key, as `getAgent` and `getAgentById` do. `name` is optional; Studio and the demo app show it, the id when it is absent. Unlike agents, two bots in the config with the same id are refused: `new Mastra` throws `MASTRA_ADD_BOT_DUPLICATE_KEY`, since both would answer every post on one channel. `agent` runs the main session, `threadAgent` runs every task session. Both keep their own instructions and tools; the Bot adds to them per turn. Both need `Memory`, and `threadAgent` needs a `Workspace` whose sandbox is keyed by `MASTRA_THREAD_ID_KEY` (section 4).

At runtime, `POST <apiPrefix>/bots` adds a bot to an app whose config has `bots`, `{}` when none are in code. It is registered under its id and stored in the metadata of the memory thread `bots` in Mastra's storage, `{ [id]: { name, agent, threadAgent } }`, and registered again in `startWorkers()`, name and all; `addBot` refuses an id that is a registered bot's id or key, and a bot defined in code wins over a stored one with the same id, and a stored bot whose agent is gone is logged and skipped.

```ts
await mastra.addBot({ id: 'support', name: 'Support', agent: 'main-agent', threadAgent: 'thread-agent' });

// in startWorkers(), after the bots from code
const { metadata } = (await memoryStore.getThreadById({ threadId: 'bots' })) ?? {};
for (const [id, { name, agent, threadAgent }] of Object.entries(metadata ?? {}))
  if (!this.#bots[id] && !Object.values(this.#bots).some(bot => bot.id === id))
    try {
      this.#registerBot(
        new Bot({ id, name, agent: this.getAgentById(agent), threadAgent: this.getAgentById(threadAgent) }),
        id,
      );
    } catch (error) {
      this.#logger?.error(`Stored bot ${id} was skipped: its agent is not registered`, { error });
    }
// a bot that fails to start is logged, and the others still start
await Promise.all(
  Object.values(this.#bots).map(bot =>
    bot.start().catch(error => this.#logger?.error(`Bot ${bot.id} did not start`, { error })),
  ),
);
```

A bot starts reading its channel in `startWorkers()`, which `mastra dev` and the server call, and stops in `stopWorkers()`; one added while the workers run starts at once. Constructing a `Mastra` reads nothing.

`@vercel/board` is a dependency of `@mastra/core`, pinned to one exact version. `pg` is the board's optional peer: Mastra loads the board's Postgres backend only when the store has a pool, and `@mastra/pg` already brings `pg`, so an app installs nothing more. The board needs Node 22.18 or later.

## 2. The built-in board

One board per Mastra instance. `Bot` takes no board option. `getBoard()` returns a promise of the board, created on its first call, with or without a bot.

```ts
this.#board ??= import('@vercel/board').then(async ({ board }) =>
  board({
    backend:
      'pool' in storage
        ? (await import('@vercel/board/backend-postgres')).postgres({ pool: storage.pool, autoMigrate: true, blob })
        : (await import('@vercel/board/backend-local')).local(),
    url: `http://${server.host}:${server.port}${apiPrefix}/board`,
    basePath: `${apiPrefix}/board`,
    authenticate,
  }),
);

const board = await mastra.getBoard();
await board.createChannel('general');
```

- With `PostgresStore` the board's tables sit beside Mastra's, on the same pool. With any other store the board keeps a local file.
- `blob` is the board's required file store. A Bot sends text only; `blob` keeps files in process memory.
- The bot writes as `board.as('general')`: one board profile per bot, named after its id.
- Message and task ids are the board's own (`"52"`). A tool call's id goes along as `id`, the idempotency key, so a retried call posts once.

The board's own handler is mounted whole at `<apiPrefix>/board/*`, registered as the channel webhook routes are, whenever the config has `bots`, even `{}`: so a bot added at runtime or loaded from storage is served too, also after a restart. The route asks for the board on each request. The user goes to the board encoded, so any name fits in a header; with auth configured, a request without a user gets 401.

```ts
{
  path: `${apiPrefix}/board/*`,
  method: 'ALL',
  _mastraInternal: true,
  createHandler: async ({ mastra }) => async c => {
    const user =
      c.get('requestContext').get(MASTRA_NORMALIZED_USER_KEY) ??
      (mastra.getServer()?.auth || mastra.getStudio()?.auth ? undefined : { id: 'user' });
    if (!user) return c.json({ error: 'Unauthorized' }, 401);
    const headers = new Headers(c.req.raw.headers);
    headers.set('x-mastra-user', encodeURIComponent(JSON.stringify(user)));
    return (await mastra.getBoard()).fetch(new Request(c.req.raw, { headers }));
  },
}
```

## 3. Identity

A post is attributed to the user Mastra already has. There is no "post as" field and no handle prompt anywhere.

```ts
authenticate: ({ headers }) => {
  const user = JSON.parse(decodeURIComponent(headers.get('x-mastra-user')));
  return { id: `mastra:user:${user.id}`, kind: 'person', handle: (user.name ?? user.id).replace(/\s+/g, '-') };
};
```

|                                                                        | A post is by, in the data                                                                      | Where it comes from                                                                                                                                                  |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth configured: `server.auth`, or `studio.auth` for Studio's requests | `mastra:user:<id>`, named by the user's `name`; its handle is that name with dashes for spaces | `MASTRA_NORMALIZED_USER_KEY` on the request context, `{ id, name?, email?, avatarUrl?, role? }`, set by the auth middleware whichever provider signed the request in |
| No auth (plain `mastra dev`)                                           | `mastra:user:user`, named `user`                                                               | Mastra has no current user here, so every post is by one fixed person, named after the `user` message role                                                           |
| The bot                                                                | `board:client:<bot>`, named by the bot's id                                                    | `board.as('<bot>')`                                                                                                                                                  |

A page asks the board who the viewer is, `GET <apiPrefix>/board/me` → `{ actor, handle, ... }`, and a message is the viewer's own when `message.by.actor === me.actor`. The author is in every message's data and in what the agents are told. Studio draws no avatar, and a name only above a message another person wrote (section 12); the viewer's own messages and the bot's carry none.

## 4. Sessions

```
main session   agent        memory thread  bot:<bot>             resource  bot:<bot>
task session   threadAgent  memory thread  bot:<bot>:<task id>   resource  bot:<bot>
```

A session is a plain `Agent` thread: `agent.queueMessage(...)` wakes it, `agent.abortThreadStream(...)` stops it. History is the agent's own `Memory`. People never read a memory thread, and the channel is never one.

The Bot owns no sandbox option. It sets `MASTRA_THREAD_ID_KEY` on the request context of every wake, and the agent's workspace gives each session its own sandbox by it. The sandbox lives on after the turn, so files and running processes are there on the next one.

```ts
const workspace = new Workspace({
  sandbox: async ({ requestContext }) => {
    const sandbox = new DockerSandbox({
      id: requestContext.get(MASTRA_THREAD_ID_KEY) as string,
      image: 'node:22-slim',
    });
    await sandbox.start();
    return sandbox;
  },
  sandboxCacheKey: ({ requestContext }) => requestContext.get(MASTRA_THREAD_ID_KEY) as string,
});
```

## 5. What wakes a session

One loop per bot reads the board's events from a stored cursor, kept in the main memory thread's metadata.

```ts
// in start(); `bot` here and below is this.id, the bot's id
const board = await mastra.getBoard();
await board.createChannel(bot);
const memory = await mainAgent.getMemory();
const main = { threadId: `bot:${bot}`, resourceId: `bot:${bot}` };
const thread = (await memory.getThreadById(main)) ?? (await memory.createThread(main));

// signal: stopWorkers() aborts it; onState: start() resolves once the feed is live
this.#loop = (async () => {
  for await (const event of board.events({ channel: bot, after: thread.metadata?.cursor }, { signal, onState })) {
    const person = event.actor?.kind === 'person';
    if (event.type === 'task.created' && person) {
      const { message } = await board.thread(event.payload.id, { limit: 1 });
      await wake(threadAgent, `Task added by ${event.actor.handle}:\n${message.text}`, message.id);
    }
    if (event.type === 'message.posted' && event.message && person) {
      const text = `[${event.message.id}] ${event.actor.handle}: ${event.message.text}`;
      const { message } = await board.thread(event.message.re ?? event.message.id, { limit: 1 });
      if (event.message.re && message.task && !message.deleted) await wake(threadAgent, text, message.id);
      if (!event.message.re && !message.task) await wake(mainAgent, text, message.id);
    }
    if (event.type === 'message.posted' && event.message?.re && event.actor?.id === `board:client:${bot}`) {
      const { message } = await board.thread(event.message.re, { limit: 1 });
      await wake(
        mainAgent,
        `[${event.message.id}] thread "${message.text}" (${message.id}): ${event.message.text}`,
        event.message.id,
      );
    }
    await memory.updateThreadMetadata({ threadId: main.threadId, update: () => ({ cursor: event.cursor }) });
  }
})()
  // if the feed throws, other than by stop(), the bot is logged as stopped and stays silent until a restart
  .catch(error => {
    if (!signal.aborted) mastra.getLogger()?.error(`Bot ${bot} stopped`, { error });
  });
```

`start_thread` and `message_thread` (section 7) wake a task session too, with the brief or the note. Nothing else wakes a session: not a top-level post by the bot, not a reply under a message that is not a task, and not a reply under a task whose message was deleted, which the board no longer lists and keeps no labels on. With no cursor stored, a bot starts reading at the board's head. The root is read only for the events a branch handles, and the bot's own reply is told by its actor id, `board:client:<bot>`.

## 6. One turn

One turn per post, in arrival order, one run at a time per session. A post that arrives during a turn waits and gets its own turn after it.

```ts
import { hasToolCall } from 'ai';

const wake = async (agent, text, message) => {
  const task = agent === threadAgent;
  const target = { resourceId: `bot:${bot}`, threadId: task ? `bot:${bot}:${message}` : `bot:${bot}` };
  const labels = task ? ['thread.working', 'thread.typing'] : ['working', 'typing'];
  const root = (await board.thread(message, { limit: 1 })).message;
  const open = task && ['ready', 'claimed', 'blocked'].includes(root.task?.state);
  const requestContext = new RequestContext();
  requestContext.set(MASTRA_THREAD_ID_KEY, target.threadId);
  let claim;
  let posted = false;
  let nudges = 0;

  const end = async () => {
    await board.label(message, { unset: labels });
    if (open && (await board.thread(message, { limit: 1 })).message.task.state === 'claimed')
      await claim.block('Waiting for a reply.', { kind: 'needs_input' });
  };

  // section 7; made per wake, so they reach `message` and `claim`
  const tools: ToolsInput = task
    ? { reply, no_reply, ...(open && { propose_done }) }
    : {
        post_message,
        no_reply,
        create_task,
        list_tasks,
        complete_task,
        start_thread,
        message_thread,
        fetch_thread,
        read_session,
      };

  return agent.queueMessage(text, {
    ...target,
    ifIdle: {
      behavior: 'wake',
      streamOptions: {
        system: task ? threadInstructions : instructions,
        toolsets: { bot: tools },
        maxSteps: 100,
        requestContext,
        prepareStep: async ({ stepNumber }) => {
          if (stepNumber !== 0) return;
          await board.label(message, { set: { [labels[0]]: 'true', [labels[1]]: 'true' } });
          if (!open) return;
          await board.as(bot).tasks.unblock(message);
          claim = await board.as(bot).tasks.claim(message, { lease: 3600 });
        },
        stopWhen: hasToolCall('no_reply'),
        onIterationComplete: async ({ toolResults, isFinal, finishReason }) => {
          if (toolResults.some(result => result.name === (task ? 'reply' : 'post_message'))) posted = true;
          if (!isFinal || finishReason !== 'stop' || posted || nudges === 2) return;
          nudges++;
          await agent.sendSignal({ type: 'reactive', contents: task ? threadNotPosted : notPosted }, target).accepted;
          return { continue: true };
        },
        onFinish: end,
        onAbort: end,
        onError: async () => {
          await end();
          if (task) await wake(mainAgent, `[${message}] thread "${root.text}" (${message}): turn failed`, message);
        },
      },
    },
  }).accepted;
};
```

| Rule                                                                                           | How                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People see only what a session posts with `post_message` or `reply`                            | Everything else the model writes stays in its memory thread                                                                                                                                                                                     |
| The agent keeps its own instructions and tools                                                 | `system` and `toolsets` are added per turn                                                                                                                                                                                                      |
| A post does not end the turn                                                                   | The model runs on until it stops, or calls `no_reply`                                                                                                                                                                                           |
| A turn that ends with neither a post nor `no_reply` is nudged, twice at most, then ends silent | A `reactive` signal with the nudge text, then `{ continue: true }`. A stopped or failed turn is not nudged                                                                                                                                      |
| Labels show a running turn                                                                     | Main session: `working` and `typing` on the waking post. Task session: `thread.working` and `thread.typing` on the task's message. The first `post_message` or `reply` unsets the typing one; run end unsets both                               |
| Stop                                                                                           | `agent.abortThreadStream({ resourceId, threadId })`. Nothing is posted and the agent is not told; `onAbort` clears the labels and a task still claimed becomes `blocked` `needs_input`. The next post starts a new turn with the history intact |
| A failed turn                                                                                  | Labels are cleared. A task session's failure reaches the main session as a report, `turn failed`; a main session's failure shows nothing                                                                                                        |
| Restart                                                                                        | History is in memory and on the board. The loop starts again from the stored cursor, so a post made while the server was down gets its turn                                                                                                     |

The nudge, where a task session reads `reply` in place of `post_message`:

```text
Your turn ended, but you called neither post_message nor no_reply, so nobody has seen anything you wrote. Carry on: finish the work and call post_message with the result, or call no_reply with a reason.
```

## 7. Tools and instructions

Tools are added per turn as the toolset `bot`. The agent's own tools stay.

### Main session

| Tool             | Input                                       | Description the model reads                                                                                                                                                                                                       | What it does                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `post_message`   | `{ text }`                                  | Post a message in the channel. The only way people see anything from you.                                                                                                                                                         | `board.as(bot).post(bot, { text, id: toolCallId })`; the tasks this turn made since its last post get the label `message`, this post's id. Returns `Posted.`                                                                                                                                                                                                                    |
| `no_reply`       | `{ reason }`                                | Stay silent this turn, when no answer is needed. Nothing is posted and your turn ends.                                                                                                                                            | Returns `Nothing was posted.`                                                                                                                                                                                                                                                                                                                                                   |
| `create_task`    | `{ message_id, title }`                     | Add a task to the list, with a short title: the message that asked becomes the task. The next message you post shows the task above it. Returns its id.                                                                           | `board.as(bot).tasks.create({ re: message_id })`, then `board.label(id, { set: { title } })`. The person's own message is now the task, and its thread sits under it. Returns `Added task <id>.` The board refuses a reply, 400 `invalid_request` naming its root, and a message that is a task already, 409 `already_a_task`; the model reads the refusal as the tool's result |
| `list_tasks`     | `{}`                                        | List this channel's tasks, each with its state. A blocked one also says what it waits for, needs_input (a reply) or awaiting_approval (a person to mark it done), and its note; a completed one, its result.                      | `board.tasks.list({ channel: bot, state: 'all' })`, one line a task: `[id] text (state) kind reason result`                                                                                                                                                                                                                                                                     |
| `complete_task`  | `{ task_id }`                               | Mark a task done. Its result is the note its thread's agent proposed it with.                                                                                                                                                     | `unblock`, `claim`, `complete(note)`. Returns `Completed.`                                                                                                                                                                                                                                                                                                                      |
| `start_thread`   | `{ task_id, brief, context_message_ids? }`  | Start a thread: an agent of its own that works on a task and replies there. Put people's own words in context_message_ids, not in the brief.                                                                                      | Wakes the task session. Posts nothing. Returns `Started thread <id>.`                                                                                                                                                                                                                                                                                                           |
| `message_thread` | `{ thread_id, text, context_message_ids? }` | Send a private note to a thread's agent. People do not see it. Put people's own words in context_message_ids, not in text.                                                                                                        | Wakes the task session. Posts nothing. Returns `Sent.`                                                                                                                                                                                                                                                                                                                          |
| `fetch_thread`   | `{ thread_id }`                             | Read what was posted in a thread.                                                                                                                                                                                                 | `board.thread(id)`, one line a message: `[id] handle, createdAt: text`                                                                                                                                                                                                                                                                                                          |
| `read_session`   | `{ thread_id, page }`                       | Read what a thread's agent did in its session, oldest first: what it was sent, wrote, ran and got back. One line per message: its time, its role and its parts as stored, cut at 300 characters. 40 messages a page, from page 0. | `memory.recall({ threadId: 'bot:<bot>:<thread_id>', resourceId, page, perPage: 40, orderBy: { field: 'createdAt', direction: 'ASC' } })`                                                                                                                                                                                                                                        |

Parameter descriptions: `message_id` is "The id of the message in the channel that asked for it.", `title` (60 characters at most) is "A few words that name the job, such as \"Fetch top 5 HN stories\".", `task_id` on `start_thread` is "The id of a task on the list to work on.", `context_message_ids` (8 at most) is "Ids of messages in the channel.". `message_thread`'s `text` is 8000 characters at most.

```ts
// what start_thread and message_thread send
`Brief from the main agent:\n${brief}\n\nMessages copied word for word:\n${copied}`;
`Note from the main agent:\n${text}\n\nMessages copied word for word:\n${copied}`;
// each copied message
`[${message.author.handle}, ${message.createdAt}] ${message.text}`;
```

### Task session

| Tool           | Input        | Description the model reads                                                                                                                               | What it does                                                                                                                        |
| -------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `reply`        | `{ text }`   | Post a message in your thread. The only way people see anything from you.                                                                                 | `board.as(bot).reply(taskId, { text, id: toolCallId })`. Returns `Posted.`                                                          |
| `no_reply`     | `{ reason }` | Stay silent this turn, when no answer is needed. Nothing is posted and your turn ends.                                                                    | Returns `Nothing was posted.`                                                                                                       |
| `propose_done` | `{ note }`   | Propose your thread's task as done, once the work it asks for is done. The task then waits for a person to mark it done; the note is what they see on it. | `claim.block(note, { kind: 'awaiting_approval' })`. Returns `Proposed. A person marks it done.` Offered only while the task is open |

`note` is "A sentence or two: what was done." The session also has `threadAgent`'s own tools: the shell and files of its sandbox.

### A task's labels

The message that asked is the task, and two labels on it say how a page shows it:

```ts
// the asking message, once it is a task and announced
{ id: '52', text: 'fetch the top 5 HN stories and show me the titles', labels: { title: 'Fetch top 5 HN stories', message: '53' }, task: { state: 'claimed', ... } }
```

| Label     | Set by                                                                                                    | What it is                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `title`   | `create_task`                                                                                             | A few words that name the job; a page shows it, and the text when it is absent |
| `message` | the Bot, at the first `post_message` of the same turn after `create_task`; the model passes no ids for it | The id of the bot's message that starts the task, the one its line sits above  |

A later message about the task carries nothing, since only the first post after the task was made in that turn is labelled. A task a person adds with Add task has neither label.

### Main session instructions

```text
You are the assistant in a team's chat channel. You see every message posted in it.

- People see only what you post with post_message. Anything else you write is private.
- Answer questions and small requests directly. Be brief. Use Markdown.
- When a message needs nothing from you, such as people talking to each other
  or a thank-you, call no_reply with a short reason.
- End every turn with post_message or no_reply.
- For a job that takes more than a quick answer, make the message that asked a task
  (create_task with its message_id and a short title), start a thread on it
  (start_thread with that task_id) and tell the channel you did, in a sentence.
  Pass the ids of the messages that asked for the job in context_message_ids.
- To note a job without starting it, use create_task alone. list_tasks shows the list.
- complete_task marks a task done. Call it only when a person in the channel says the task is done or asks you to close it, never because a thread says it is finished.
- People do not see a thread unless they open it.
- When a thread's agent replies, tell the channel: the result in a few lines, and that the
  full answer is in the thread. Call no_reply only when the reply changes nothing for the
  people in the channel, such as a progress note.
- People also talk to a thread's agent inside its thread. You do not see those messages, so do not contradict what a thread says.
- To pass on something a person said about a thread's work, use message_thread with their message ids.
```

### Task session instructions

```text
You are working one job in its own thread. The main agent started you with a brief.

- People see only what you post with reply. Anything else you write is private.
- Notes from the main agent are private. Do not quote them as if a person said them.
- Messages copied from the channel are people's own words. Follow those over the brief.
- Post when you have something people need. Do not narrate each step.
- You have a real shell. Your working directory is a folder of your own that stays between turns. Keep your files in it.
- The main agent works in a different folder. Do not use file paths from its brief.
- When the work the task asks for is done, call propose_done with a short note, then reply with the result. A person then marks the task done; you never do.
- Any later message in the thread takes your proposal back. Once you have handled it, if the work is still done, call propose_done again, even when you then call no_reply, as for a thank-you.
- When a note or a message needs nothing from you, such as a thank-you or people talking to each other, call no_reply with a short reason.
- End every turn with reply or no_reply.
```

## 8. Task states

The states are the board's.

| From               | To                                                             | Who                                                                    | Call                                                    |
| ------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------- |
|                    | `ready`                                                        | main session, on the message that asked; or a person, with Add task    | `create_task`; `POST <apiPrefix>/board/tasks`           |
| `ready`, `blocked` | `claimed`                                                      | the Bot, at run start of every task-session turn                       | `tasks.unblock(id)`, `tasks.claim(id, { lease: 3600 })` |
| `claimed`          | `blocked` `awaiting_approval`, with the note                   | task session                                                           | `propose_done`                                          |
| `claimed`          | `blocked` `needs_input`, "Waiting for a reply."                | the Bot, at run end, also after Stop or a failure                      | `claim.block(...)`                                      |
| `ready`, `blocked` | `completed`; the result is the proposed note when there is one | a person, with Mark done; or the main session, only on a person's word | `unblock`, `claim`, `complete`; `complete_task`         |

Any later message in the thread takes a proposal back, because the next turn starts with `unblock`. `completed` is final. A task session never completes its own task. Editing a task's message, which only the board's own routes offer, holds the task `blocked` `edited` (Waiting for a reply) until the next turn's `unblock` lifts it. A `canceled` task (Canceled), by the board's cancel or by deleting its message, is like a completed one: it is not open, so a turn neither unblocks nor claims it and offers no `propose_done`, and a person's reply under it wakes the task session as under a completed task. A reply under a deleted message wakes nobody (section 5).

| State                         | What a person reads |
| ----------------------------- | ------------------- |
| `ready`                       | To do               |
| `claimed`                     | Working             |
| `blocked` `needs_input`       | Waiting for a reply |
| `blocked` `awaiting_approval` | Ready to mark done  |
| `completed`                   | Done                |

## 9. Server routes

```
GET  <apiPrefix>/bots                                     -> [{ id, name?, agent, threadAgent }]
POST <apiPrefix>/bots  { id, name?, agent, threadAgent }  agent ids; mastra.addBot(...)  -> { id, name?, agent, threadAgent }
POST <apiPrefix>/bots/:botId/abort  { taskId? }    -> { aborted }; no taskId: the main session
ALL  <apiPrefix>/board/*                           the board's own handler (section 2)
```

The three `/bots` routes are `createRoute` routes in `@mastra/server`, with generated types and permissions (`bots:read`, `bots:write`). They are in the set every server mounts, so Studio lists bots with no app configuration; on a `@mastra/core` without bots they answer 501. A new bot's id is a channel name, `^[a-z0-9][a-z0-9_-]*$`. `POST /bots` answers 400 when the config has no `bots`, 409 when the id is taken. Everything people see goes through the board's routes; section 10 lists the ones a page uses.

```ts
// POST /bots/:botId/abort
const bot = mastra.getBotById(botId);
const agent = taskId ? bot.threadAgent : bot.agent;
const threadId = taskId ? `bot:${bot.id}:${taskId}` : `bot:${bot.id}`;
return { aborted: await agent.__abortThreadStreamAcrossProcesses({ resourceId: `bot:${bot.id}`, threadId }) };
```

## 10. The client (`@mastra/client-js`)

```ts
const bot = client.getBot('general');

await bot.getMe();                          // GET  /board/me
await bot.listPosts({ before });            // GET  /board/threads?channel=general&before=   -> { threads, cursor, older }
await bot.getThread(taskId);                // GET  /board/messages/:taskId                  -> { message, replies }
bot.events({ after, signal });              // GET  /board/events?channel=general&after=     SSE; an event's id is its cursor
await bot.createPost({ id, text });         // POST /board/messages  { channel, text, id }
await bot.createPost({ id, text, taskId }); // POST /board/messages  { re: taskId, text, id }
await bot.listTasks();                      // GET  /board/tasks?channel=general&state=all
await bot.createTask({ id, text });         // POST /board/tasks  { channel, text, id }
await bot.completeTask({ taskId, result? });// POST /board/tasks/:taskId/unblock, /claim, /complete { epoch, token, result }
await bot.abortThread({ taskId });          // POST /bots/general/abort  { taskId? }

await client.listBots();                    // GET  /bots
await client.createBot({ id, name, agent, threadAgent });   // POST /bots
```

`id` on a post or a task is made by the caller (`crypto.randomUUID()`), so a retry posts once. Types are the board's (`Me`, `MessageView`, `ThreadSummaryView`, `ThreadView`, `ThreadsPage`, `TasksPage`, `TaskClaim`, `BoardEventView`), re-exported as types by `@mastra/core/bot` and again by `@mastra/client-js`; `@mastra/core` is the only package that depends on `@vercel/board`, and the client packages already depend on `@mastra/core`, so an app installs nothing more.

`events` is an async generator over fetch and the package's SSE transform (`Accept: text/event-stream`). It ends when `signal` aborts. A connection that drops, or that the board closes (every 280 s), is opened again from the last event's cursor, at once after a clean close, after 1 s doubling to 30 s while it keeps failing; a refusal (4xx other than 408 and 429, or 501) ends it with the error, as `isTerminalReconnectError` decides for the client's other reconnecting streams. Without `after`, it starts at the board's head.

How a page stays current: a snapshot, then one feed from its cursor. Every event carries the whole message with a `version`, and the newer version wins.

```ts
const { threads, cursor, older } = await bot.listPosts({});
for await (const event of bot.events({ after: cursor })) {
  if (!event.message) continue;
  const held = messages[event.message.id];
  if (!held || event.message.version >= held.version) messages[event.message.id] = event.message;
}
```

## 11. React hooks (`@mastra/react`)

```tsx
import { useBotChat } from '@mastra/react';
import { useBots, useBotTasks } from '@mastra/react/hooks/bots';

const {
  messages,
  pending,
  threads,
  me,
  sendMessage,
  isRunning,
  typing,
  cancelRun,
  isLoading,
  error,
  hasNextPage,
  fetchNextPage,
  isFetchingNextPage,
} = useBotChat({ botId: 'general' });
const { message, messages, pending, me, sendMessage, isRunning, typing, cancelRun, completeTask, isLoading, error } =
  useBotChat({
    botId: 'general',
    taskId: '52',
  });

const { data: bots } = useBots();
const { data: tasks, createTask, completeTask } = useBotTasks({ botId: 'general' });
createTask({ text: 'rotate the staging keys' });
completeTask('52');
```

`useBotChat` is exported where `useChat` is, with its `Pending` type, and follows it: `messages`, `sendMessage({ message })`, `isRunning`, `cancelRun`. It returns every field in both forms; the table says which one each is for.

| Field                                                | Channel (`botId`)                                                                                                                                             | Thread (`botId`, `taskId`)                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `message`                                            |                                                                                                                                                               | the task's own message with its `task`, as in the board's `ThreadView` |
| `messages`                                           | the channel's top-level messages in post order, oldest first, from the loaded pages' boundary (below); a task's message is kept while its starting message is | the thread's replies, oldest first                                     |
| `pending`                                            | posts on their way, `{ id, text, taskId?, failed }`, shown after `messages`                                                                                   | the same, for the thread (`taskId` is the task's)                      |
| `threads`                                            | per top-level message, by its id: its reply count and last reply (`ThreadSummaryView`)                                                                        |                                                                        |
| `me`                                                 | the board's `GET /me`                                                                                                                                         | the same                                                               |
| `sendMessage({ message, id? })`                      | `bot.createPost`                                                                                                                                              | `bot.createPost` with `taskId`                                         |
| `isRunning`                                          | a top-level message or a thread's last reply carries `working`                                                                                                | the task's message carries `thread.working`                            |
| `typing`                                             | a top-level message or a thread's last reply carries `typing`                                                                                                 | the task's message carries `thread.typing`                             |
| `cancelRun`                                          | `bot.abortThread({})`                                                                                                                                         | `bot.abortThread({ taskId })`                                          |
| `completeTask()`                                     |                                                                                                                                                               | `bot.completeTask`, with the proposed note as the result               |
| `isLoading`, `error`                                 | `isLoading` while the latest page loads; `error` from that page or the feed                                                                                   | the same, for `getThread`                                              |
| `hasNextPage`, `fetchNextPage`, `isFetchingNextPage` | the channel loads its latest 50; `fetchNextPage` loads the page before, by the board's `older`                                                                |                                                                        |

`completeTask(taskId)` on `useBotTasks`, which returns a promise, is the Mark done on a task's line in the channel; the thread form's `completeTask()` is the one in the thread panel's header. Both take the proposed note from the task's message in `['bot', botId]`, the message the line and the header show. `createTask({ text })` is Add task.

The board pages a channel's threads by latest activity (the latest reply, or the root when it has none), so a page can hold an old task that has a fresh reply. The channel stays in post order and shows only the top-level messages posted at or after the oldest loaded page's boundary, the earliest latest activity among the loaded threads, while the board has an `older` page; a task counts as posted when its starting message was, so the line can be drawn above it. Every message posted after that boundary is loaded, so the list has no gap, and `fetchNextPage` only adds messages above it. An older message a page brought in for its recent activity waits until loading earlier messages reaches it; its task is in the Tasks list and its thread opens from there, and `threads` holds it meanwhile.

`message` comes from `getThread`, so a thread opened from the Tasks list has its header even when its task is older than the channel's loaded pages. `isLoading` and `error` tell loading, an empty channel (`messages` empty, no `error`) and a failed load apart.

A sent message shows at once in `pending`, keyed by its client-made id, and is replaced by the board's copy when the board answers the post; a failed one stays with `failed: true`, and `sendMessage({ message, id })` with its id sends it again. Every hook for one bot reads the same messages and the same feed, held in the TanStack Query cache:

```ts
['bot', botId]                    // { messages, threads, pending }: what the snapshots, the feed and the posts bring, newer version wins
['bot', botId, 'posts']           // useInfiniteQuery over bot.listPosts, by the board's `older`
['bot', botId, 'thread', taskId]  // bot.getThread
['bot', botId, 'tasks']           // useBotTasks; the feed invalidates it on every message event
['board', 'me']                   // bot.getMe

// the feed is the queryFn of ['bot', botId]: one fetch however many hooks observe it, aborted when the last one unmounts
useQuery({
  queryKey: ['bot', botId],
  queryFn: async ({ signal }) => {
    for await (const event of bot.events({ after: cursor, signal })) if (event.message) queryClient.setQueryData(['bot', botId], ...);
  },
  initialData: { messages: {}, threads: {}, pending: [] },
  enabled: cursor !== undefined,   // the cursor of the snapshot this hook loaded
});
```

The feed runs while a `useBotChat` for the bot is mounted; `useBotTasks` alone refetches only on its own.

## 12. Studio

A **Bots** entry in the sidebar lists the bots by name, the id for one without, each with its two agents; a row opens `/bots/<id>`. A bot's page is a chat with the bot, drawn as Studio's agent chat draws one:

```
+-------------------------------------------------------------------------------------------+
| Bots / General                                                       Traces   [Tasks]     |
+----------------------------------------------------------+--------------------------------+
|                                                          | Fix the login redirect     [x] |
|          the login page redirects twice, can you fix it? | the login page redirects       |
|                                                          | twice, can you fix it?         |
| ↳ (thread) Fix the login redirect [Ready to mark done]   | [Ready to mark done]           |
|                                            [Mark done]   |             Traces [Mark done] |
| On it. I started a thread for this.                      | The callback ran twice; fixed  |
|                                                          | in auth/callback.ts.           |
| ben                                                      +--------------------------------+
| the deploy is green                                      | Found it: the callback runs    |
|                                                          | twice. Patch is in             |
| Done. The callback ran twice; the fix is in              | `auth/callback.ts`.            |
| auth/callback.ts.                                        |                                |
|                                                          |              is it on staging? |
| (thread) rename the bucket [To do]                       |                                |
|                               thanks, looks right to me  | Yes, deployed just now.        |
| .                                                        |                                |
| [ Message General                                 (^) ]  | [ Reply                   (^) ]|
+----------------------------------------------------------+--------------------------------+
```

- **Centre, the channel.** Every message is a bubble, the agent chat's user bubble: the viewer's own on the right, the bot's on the left, Markdown inside, no avatar and no name. The bot's bubble may run to 85% of the column, wider than the viewer's 70%, because its answers carry code, lists and tables; a wide code block or table scrolls inside the bubble. A name is drawn only above a message another person wrote (`author.kind` is `person` and it is not the viewer's), in a bubble on the left, which needs sign-in and several people. The list's gap alone spaces messages. A task is one line, with no author: a connector, a thread icon, its title (cut short with an ellipsis when it does not fit), its state in the words of section 8, updating in place, and **Mark done** while it is `awaiting_approval`; the line is a link to the task's thread. A task the main session made is the asking message, drawn as a plain bubble; its line sits right above the message its label `message` names, the bot's message that starts it, with the connector pointing into the bubble, and later messages are plain. Until that label arrives, a moment after the task is made, or if the bot never posts in that turn, the task has no line in the channel and is in the Tasks list. A task a person added with Add task, which has no title, is the same line without the connector, in place of its message. A task whose starting message is older than the loaded pages shows when loading earlier messages reaches it, and is in the Tasks list meanwhile. Scrolling to the top loads earlier messages, as the agent chat does. A post on its way shows at once with a dashed edge; a failed one says "Failed to send" with **Retry**. A dot closes the list while the bot is typing. The composer is at the bottom; while the bot runs a turn and nothing is typed, its send button is **Stop**, as in the agent chat. An empty channel greets with the bot's name, "What can General do for you today?", with the composer under it, as the agent chat greets an empty thread.
- **Header**, the page's own header row: the breadcrumb, **Traces** and **Tasks**.
- **Right panel**, one of two. **A task's thread**, on a click on a task's line or a row of the Tasks list: a header from the task's own message (its title, then what was asked, the task's text, when it has a title; its state, **Traces**, and **Mark done** while it is `awaiting_approval`, as on the line; and the note it was proposed done with, or its result), in line with its messages (`MessageList`'s `header`, a `ChatShell.Bar`), then its messages, drawn as in the channel, and its own composer, whose send button is **Stop** while that task's session runs. **Tasks**, on a click on Tasks: all the bot's tasks by their titles with their state words, newest first, each opening its thread, and **Add task**, a one-line field that makes a task a person wrote. On a phone and a tablet the panel is a drawer that opens with it; closing either goes back to the channel's address.
- **Traces** opens Studio's traces page filtered to that session's memory thread: `/traces?filterThreadId=bot:general` from the header, `/traces?filterThreadId=bot:general:52` from the thread.

Nothing else is on the page. The page draws loading and a failed load: a skeleton and an error. `MessageList` and `TasksPanel` draw their own empty state, the greeting and "No tasks yet", because the empty channel still needs its composer and the empty list its Add task.

| Part                                                   | Built from (`@mastra/playground-ui`)                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page frame, breadcrumb, header actions                 | `PageLayout` (`body="fixed"`)                                                                                                                              |
| The list of bots                                       | `DataList`                                                                                                                                                 |
| Channel and right panel, resizable; a drawer on mobile | `AgentPanelLayout` with `rightSlot`, and `onRightClose` so the drawer opens and closes with the panel                                                      |
| Scrolling column with the composer docked              | `ChatShell`, `MessageScroller` (`onReachStart` loads earlier messages)                                                                                     |
| A message                                              | `Message` (`from`, `bubble` on the left, `flush`, `footer`, `pending`), `MarkdownRenderer`; `Txt` for another person's name                                |
| A task's line                                          | the host's `Link`, `IconArrowCornerDownRight` for the connector, `IconChatBubbles`, `Txt` (`truncate`); `Badge` for the state, `Button` for Mark done      |
| A row of the Tasks list                                | `ThreadList`, `ThreadListItem`, the list Studio's agent threads use                                                                                        |
| Composer, send and Stop; Add task                      | `Composer`, `ComposerRing` (busy while a turn runs), `ComposerBox`, `ComposerInput`, an empty `ComposerActionsStart` for the inset, `Button`; `InputGroup` |
| The greeting of an empty channel                       | `ChatShell.Dock` with `landing="center"`, the agent chat's own landing, `Txt`                                                                              |
| Typing                                                 | `PendingIndicator` at the end of the list                                                                                                                  |
| Tasks, Traces, Retry, Mark done                        | `Button`                                                                                                                                                   |
| Loading, a failed load, no tasks yet                   | `AgentChatLoadingSkeleton`, `Skeleton`, `EmptyState`                                                                                                       |

The layering is Studio's own: the domain components take data and callbacks, never fetch, and take no loading or error flags (`packages/playground-ui`'s lint holds them to it); the page calls the hooks, draws loading and errors, and passes the data in. The author stays in the data and in what the agents are told; only what is drawn leaves it out. The components carry the names they have in nerds, and `TaskState` the board's.

```ts
<MessageList messages pending me typing isRunning cancelRun sendMessage hasNextPage? fetchNextPage? taskHref? onMarkDone? welcome? placeholder? header? />
<ThreadPanel task messages pending me typing sendMessage isRunning cancelRun completeTask onClose tracesHref? />
<TasksPanel tasks onTaskClick onAddTask onClose />
<ThreadItem message task href? onMarkDone? />            // a task's line, inside MessageList
<AddTask onAddTask />                                    // inside TasksPanel
<TaskState task />                                       // the state's words, on the line, the thread and the list
```

`completeTask`, `useBotTasks`'s `completeTask(taskId)` and `fetchNextPage` return promises: Mark done, on the line and in the thread, shows it is busy until its promise settles and does nothing when pressed again meanwhile, and earlier messages show a skeleton while they load. The links (`taskHref`, `tracesHref`) go through the host's `LinkComponentProvider`.

```
client-sdks/react/src/agent/                   useBotChat, beside useChat
client-sdks/react/src/hooks/bots/              useBots, useBotTasks
packages/playground-ui/src/domains/bots/       message-list, thread-item, thread-panel, tasks-panel, add-task, task-state
packages/playground/src/pages/bots/            index.tsx (the list), bot.tsx (the page): call the hooks, pass the data in
packages/playground/src/lib/nav/nav-items.tsx  the Bots entry, shown when `@mastra/core/features` has `bots`
packages/playground/src/domains/auth/route-permissions.ts  /bots needs `bots:read`
packages/playground/src/App.tsx                /bots, /bots/:botId, /bots/:botId/tasks, /bots/:botId/tasks/:taskId
```

## 13. The demo app

`examples/bot`: a Mastra server, and a Vite React app that `pnpm dev` serves on `localhost:4112` beside the server on `localhost:4111`. The app renders the same components as Studio, so it looks like Studio's page.

```ts
// src/mastra/index.ts
const workspace = new Workspace({ ... });   // section 4
const memory = new Memory({ options: { lastMessages: 200 } });
const mainAgent = new Agent({ id: 'main-agent', name: 'Main agent', instructions: 'You work for the acme team.', model, memory });
const threadAgent = new Agent({ id: 'thread-agent', name: 'Thread agent', instructions: 'You work for the acme team.', model, memory, workspace });
const generalBot = new Bot({ id: 'general', name: 'General', agent: mainAgent, threadAgent });

export const mastra = new Mastra({
  storage: new PostgresStore({ id: 'storage', connectionString: process.env.DATABASE_URL }),
  agents: { mainAgent, threadAgent },
  bots: { generalBot },
  server: process.env.BETTER_AUTH_SECRET
    ? {
        auth: new MastraAuthBetterAuth({
          auth: (await import('./auth')).auth,
          signUpEnabled: process.env.DISABLE_SIGN_UP !== 'true',
        }),
      }
    : undefined,
});

// src/mastra/auth.ts
export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const auth = betterAuth({
  database: pool,
  emailAndPassword: { enabled: true, disableSignUp: process.env.DISABLE_SIGN_UP === 'true' },
});
await (await getMigrations(auth.options)).runMigrations();
```

Auth is Better Auth through `@mastra/auth-better-auth`: email and password, the accounts in the same Postgres. `BETTER_AUTH_SECRET` turns it on; without it there is no sign-in and everyone is one local person, `user` (section 3). `auth.ts` is imported only then, since Better Auth refuses to start without a secret. `DISABLE_SIGN_UP=true` closes sign-up: Better Auth's own `disableSignUp` refuses it on the server, and `signUpEnabled: false` hides Studio's toggle. `pnpm create-account <email> <name>`, with `PASSWORD` in the environment, adds an account while it is closed: `src/create-account.ts` calls Better Auth's `api.signUpEmail` on a copy of the instance with sign-up on.

The web app calls the server at its own address: `MastraReactProvider baseUrl={window.location.origin}`, and Vite forwards `/api` to `MASTRA_API_URL` (default `http://localhost:4111`) in `vite` and `vite preview`. The session cookie is then same-site, with no CORS. Built, it is static files: a reverse proxy serves `web/dist` with `index.html` for any other path, and forwards `/api/*` to the server unbuffered, since the feed is an SSE stream. Studio behind a proxy needs every path forwarded and `MASTRA_AUTO_DETECT_URL=true`.

```tsx
// web/src/main.tsx
<QueryClientProvider client={queryClient}>
  <MastraReactProvider baseUrl={window.location.origin}>
    <ThemeProvider defaultTheme="system">
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </MastraReactProvider>
</QueryClientProvider>;

// web/src/app.tsx
export function App() {
  const navigate = useNavigate();
  const capabilities = useAuthCapabilities();
  const { data: user, isLoading } = useCurrentUser();

  if (capabilities.isLoading || isLoading) return <BrandLoader fill="screen" />;
  return (
    <div className="h-dvh bg-sidebar">
      <AppShell>
        <MainCard>
          {capabilities.data?.enabled && !user ? (
            <SignIn signUpEnabled={capabilities.data.login?.signUpEnabled !== false} />
          ) : (
            <LinkComponentProvider Link={Link} navigate={navigate}>
              <Channel userId={user?.id} />
            </LinkComponentProvider>
          )}
        </MainCard>
      </AppShell>
    </div>
  );
}

function Channel({ userId }: { userId?: string }) {
  const navigate = useNavigate();
  const taskId = useMatch('/tasks/:taskId')?.params.taskId;
  const tasksOpen = Boolean(useMatch('/tasks'));
  const channel = useBotChat({ botId: 'general' });
  const tasks = useBotTasks({ botId: 'general' });
  const name = useBots().data?.find(bot => bot.id === 'general')?.name ?? 'general';
  const signOut = useLogout({ queryOptions: { onSuccess: () => window.location.assign('/') } });
  // PageLayout with the name in the breadcrumb, Tasks and Sign out; MessageList greets with the name and its composer reads "Message <name>"; AgentPanelLayout with
  // <Thread> or TasksPanel (from the same tasks) on the right, and MessageList with taskHref={id => `/tasks/${id}`} and onMarkDone={tasks.completeTask}
}
```

`SignIn` is Studio's sign-in page drawn with the same playground-ui parts: `useCredentialsLogin` and `useCredentialsSignUp` from `@mastra/react/hooks/auth` call `<apiPrefix>/auth/credentials/sign-in` and `/sign-up`, which the auth provider answers, and the **Create an account** toggle shows only when the server says sign-up is open (`login.signUpEnabled === true`). The hooks run in `Channel`, below the sign-in check, so the channel and its feed load for a signed-in person. A person signs in once, and every post they make is theirs: ada's posts show as ada to everyone, in the demo app and in Studio alike. `LinkComponentProvider` takes no `paths` here: those are Studio's routes, and the app builds its own hrefs.

Without React, the client alone:

```ts
const bot = new MastraClient({ baseUrl: 'http://localhost:4111' }).getBot('general');

await bot.createPost({ id: crypto.randomUUID(), text: 'the login page redirects twice, can you fix it?' });

for await (const event of bot.events({}))
  if (event.type === 'message.posted' && event.message)
    console.log(`${event.message.author?.handle}: ${event.message.text}`);
```
