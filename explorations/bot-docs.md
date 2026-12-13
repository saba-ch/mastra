# Bots

A bot is a chat channel with an agent in it. People post in the channel, and the bot's main agent reads every post: it answers, or stays silent when nothing is needed from it. When a post asks for real work, the bot turns it into a task. Each task gets its own agent, its own thread of replies and its own sandbox, and reports back to the channel when it has something to show.

Use a bot when a team should share one conversation with an agent and hand it jobs that run on their own, instead of each person chatting with an agent in a private thread.

## Quickstart

Define two agents and register a bot:

```ts
import { Mastra } from '@mastra/core';
import { Agent } from '@mastra/core/agent';
import { Bot } from '@mastra/core/bot';
import { Workspace } from '@mastra/core/workspace';
import { MASTRA_THREAD_ID_KEY } from '@mastra/core/request-context';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import { DockerSandbox } from '@mastra/docker';

const memory = new Memory();

const mainAgent = new Agent({
  id: 'main-agent',
  name: 'Main agent',
  instructions: 'You work for the acme team.',
  model: 'anthropic/claude-sonnet-5.5',
  memory,
});

const threadAgent = new Agent({
  id: 'thread-agent',
  name: 'Thread agent',
  instructions: 'You work for the acme team.',
  model: 'anthropic/claude-sonnet-5.5',
  memory,
  workspace: new Workspace({
    sandbox: async ({ requestContext }) => {
      const sandbox = new DockerSandbox({ id: requestContext.get(MASTRA_THREAD_ID_KEY) as string });
      await sandbox.start();
      return sandbox;
    },
    sandboxCacheKey: ({ requestContext }) => requestContext.get(MASTRA_THREAD_ID_KEY) as string,
  }),
});

const generalBot = new Bot({
  id: 'general',
  name: 'General',
  agent: mainAgent,
  threadAgent,
});

export const mastra = new Mastra({
  storage: new PostgresStore({ id: 'storage', connectionString: process.env.DATABASE_URL }),
  agents: { mainAgent, threadAgent },
  bots: { generalBot },
});
```

Run `mastra dev` and open **Bots** in Studio. Post a message in **General** and the bot answers.

| Option        | What it is                                                             |
| ------------- | ---------------------------------------------------------------------- |
| `id`          | The bot's id and the name of its channel                               |
| `name`        | Optional. What Studio and your app show for the bot; the id when unset |
| `agent`       | Answers in the channel                                                 |
| `threadAgent` | Works each task in the task's thread                                   |

As with agents, the key in `bots` is only the key the bot is registered under: `mastra.getBot('generalBot')` finds it by key and `mastra.getBotById('general')` by id.

Both agents keep their own instructions, tools and model. The bot adds what they need to post, stay silent and manage tasks.

## How a bot behaves

**In the channel.** The main agent sees every post, with the name of who wrote it. It answers questions and small requests directly. When people are talking to each other, it stays silent. People see only what the bot posts; its reasoning stays private.

**Tasks.** When a post asks for a job that takes more than a quick answer, the bot answers that it's starting on it and makes its own message the task, with a short title. Your post stays as you wrote it. The task shows as one line, its title and its state, above the bot's message, and the work happens in the thread under that message. The task's agent gets your own words. You can also add a task yourself from the Tasks list: it shows as the same line where you added it.

**Threads.** A task's thread is where its agent works. The agent has its own sandbox with a shell and files that stay between turns, and it posts in the thread when it has something you need. Reply in the thread to talk to that agent directly. When it posts, the main agent tells the channel the result in a few lines.

**Finishing a task.** When the work is done, the task's agent proposes it as done with a short note. A person marks it done. A new reply in the thread takes the proposal back until the agent has handled it.

| A task's line says  | Meaning                                                                          |
| ------------------- | -------------------------------------------------------------------------------- |
| To do               | On the list, not started                                                         |
| Working             | Its agent is running                                                             |
| Waiting for a reply | Its agent stopped and needs something from you                                   |
| Ready to mark done  | Its agent proposed it as done; the line shows **Mark done**, the thread the note |
| Done                | A person marked it done                                                          |

**One at a time.** Each post gets its own turn, in the order posts arrive. A post made while the bot is working waits and is answered next. **Stop** ends the running turn; the next post starts a new one with the history intact.

**Restarts.** The conversation, the tasks and each agent's history are stored. A post made while the server was down is answered when it starts again.

## Who a post is from

A post is from whoever is signed in. There is nothing to fill in.

| Setup                                                       | A post is from     |
| ----------------------------------------------------------- | ------------------ |
| Auth configured (`server.auth`, or `studio.auth` in Studio) | The signed-in user |
| No auth (plain `mastra dev`)                                | One local person   |
| The bot                                                     | The bot            |

Every message carries its author, and the agents are told who wrote it. Studio draws every message as a bubble: your messages and the bot's show no name, and a message another signed-in person wrote shows theirs above it.

With auth configured, every bot and channel route needs a signed-in user, so nobody can read the channel, post, add a task or stop a run without one. Any auth provider works. For people who sign in with an email and a password stored in your own database, use Better Auth (`@mastra/auth-better-auth`); `examples/bot` shows it.

## Use a bot in your app

### With React

```tsx
import { useBotChat } from '@mastra/react';
import { useBotTasks } from '@mastra/react/hooks/bots';

export function Channel() {
  const { messages, pending, me, sendMessage, isRunning, cancelRun, isLoading, error } = useBotChat({
    botId: 'general',
  });

  if (isLoading) return <p>Loading…</p>;
  if (error) return <p>{error.message}</p>;

  return (
    <>
      {messages.length === 0 && <p>No messages yet</p>}
      {messages.map(message => (
        <p key={message.id}>
          <b>{message.by.actor === me?.actor ? 'You' : message.author?.handle}</b> {message.text}
        </p>
      ))}
      {pending.map(post => (
        <p key={post.id}>
          <b>You</b> {post.text}{' '}
          {post.failed && <button onClick={() => sendMessage({ message: post.text, id: post.id })}>Retry</button>}
        </p>
      ))}
      {isRunning && <button onClick={cancelRun}>Stop</button>}
      <form action={data => sendMessage({ message: String(data.get('text')) })}>
        <input name="text" placeholder="Message General" />
      </form>
    </>
  );
}

export function Thread({ taskId }: { taskId: string }) {
  const { message, messages, sendMessage, completeTask } = useBotChat({ botId: 'general', taskId });

  return (
    <>
      <h2>{message?.text}</h2>
      {message?.task?.blocked?.kind === 'awaiting_approval' && <button onClick={completeTask}>Mark done</button>}
      {messages.map(reply => (
        <p key={reply.id}>{reply.text}</p>
      ))}
      <form action={data => sendMessage({ message: String(data.get('text')) })}>
        <input name="text" placeholder="Reply" />
      </form>
    </>
  );
}

export function Tasks() {
  const { data: tasks, createTask, completeTask } = useBotTasks({ botId: 'general' });
  // each task with its state; createTask({ text }) adds one, completeTask(taskId) marks one done
}
```

| Hook                            | Returns                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useBotChat({ botId })`         | The channel: `messages`, `pending`, `threads` (reply count and last reply per message), `me`, `sendMessage`, `isRunning`, `typing`, `cancelRun`, `isLoading`, `error`, `hasNextPage`, `fetchNextPage`, `isFetchingNextPage` |
| `useBotChat({ botId, taskId })` | One task's thread: `message` (the task's own message), `messages` (its replies), `pending`, `me`, `sendMessage`, `isRunning`, `typing`, `cancelRun`, `completeTask()`, `isLoading`, `error`                                 |
| `useBotTasks({ botId })`        | `data` (the tasks with their state), `createTask({ text })`, `completeTask(taskId)` (a promise)                                                                                                                             |
| `useBots()`                     | `data` (the bots)                                                                                                                                                                                                           |

`useBotChat` follows `useChat`. The channel's `messages` are in post order. Its pages come by latest activity, so it shows only what was posted since the oldest loaded page begins, and loading earlier messages (`fetchNextPage`) only ever adds above; a task that is older but still active is in the Tasks list until then. Messages update live, and a message you send shows at once in `pending` while it is on its way. A failed one stays there; `sendMessage({ message, id })` with its `id` sends it again, and it still posts once. Each pending post is `{ id, text, taskId?, failed }`.

Mark done, from the thread's `completeTask()` or `useBotTasks`'s `completeTask(taskId)`, completes the task with the note its agent proposed it with, the note the task's message shows.

To draw the channel as Studio does, pass what the hooks return to the Bots components of `@mastra/playground-ui`: `MessageList` for the channel, `ThreadPanel` for a task's thread and `TasksPanel` for the task list.

```tsx
import { MessageList } from '@mastra/playground-ui/domains/bots/message-list';
import { useBotChat } from '@mastra/react';
import { useBotTasks } from '@mastra/react/hooks/bots';

export function Channel() {
  const channel = useBotChat({ botId: 'general' });
  const { completeTask } = useBotTasks({ botId: 'general' });

  if (!channel.me) return null;
  return (
    <MessageList
      {...channel}
      me={channel.me}
      taskHref={id => `/tasks/${id}`}
      onMarkDone={completeTask}
      welcome="General"
      placeholder="Message General"
    />
  );
}
```

### With the client

```ts
import { MastraClient } from '@mastra/client-js';

const bot = new MastraClient({ baseUrl: 'http://localhost:4111' }).getBot('general');

await bot.createPost({ id: crypto.randomUUID(), text: 'the login page redirects twice, can you fix it?' });

const { threads, cursor } = await bot.listPosts({});

for await (const event of bot.events({ after: cursor })) {
  if (event.type === 'message.posted' && event.message)
    console.log(`${event.message.author?.handle}: ${event.message.text}`);
}
```

| Method                                  | What it does                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------- |
| `bot.listPosts({ before })`             | A page of the channel's threads by latest activity, newest last                   |
| `bot.getThread(taskId)`                 | A task's message and its replies                                                  |
| `bot.events({ after, signal })`         | A live feed of changes from a cursor; it reconnects from the last event by itself |
| `bot.createPost({ id, text, taskId? })` | Post in the channel, or reply in a task's thread                                  |
| `bot.listTasks()`                       | The bot's tasks with their state                                                  |
| `bot.createTask({ id, text })`          | Add a task                                                                        |
| `bot.completeTask({ taskId, result? })` | Mark a task done                                                                  |
| `bot.abortThread({ taskId? })`          | Stop the running turn in the channel, or in a task's thread                       |
| `bot.getMe()`                           | Who the caller is                                                                 |

The `id` you pass on a post or a task is yours to make. Sending the same `id` twice posts once.

## Studio

**Bots** in the sidebar lists your bots by name, or by id for a bot without one. A bot's page has:

- **The channel** in the centre, as a chat in bubbles: the bot's answers on the left, your messages on the right, each task as a line above the bot's message that starts it, and the composer at the bottom. Another person's message carries their name. While the bot is running a turn, the send button is **Stop**.
- **A task's thread** in a panel on the right when you click a task's line or a task in the Tasks list: the task's title, its state, the note it was proposed done with, and **Mark done** when it is ready, as on the line, then its messages and its own composer, with **Stop** while the task's agent runs.
- **Tasks**, in the same panel: every task with its state, newest first, and **Add task**.
- **Traces**, a link to the traces of the agent behind the channel or the thread.

## Create a bot at runtime

```ts
await mastra.addBot({ id: 'support', name: 'Support', agent: 'main-agent', threadAgent: 'thread-agent' });
```

Or from a client:

```ts
await client.createBot({ id: 'support', name: 'Support', agent: 'main-agent', threadAgent: 'thread-agent' });
```

The bot is stored at once, and creates its channel and starts reading once the server's workers run, which is at once on a running server. It needs `bots` in the Mastra config, `{}` when no bot is defined in code. A bot created at runtime is stored, with its name, and comes back after a restart. A bot defined in code wins over a stored one with the same id.

## Requirements

- **Memory.** Both agents need `Memory`. It holds what each agent did; the channel holds what people see.
- **Storage.** With `PostgresStore`, the channel's data sits in the same database as the rest of Mastra. With any other store, it is kept in a local file.
- **Sandbox.** `threadAgent` needs a workspace with a sandbox keyed by the thread, as in the quickstart, so each task works in its own.
- **Node.** 22.18 or later.
