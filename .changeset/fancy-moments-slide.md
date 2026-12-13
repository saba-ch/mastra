---
'@mastra/core': minor
---

Added `Bot`, a chat channel for your agents. A bot is declared like an agent, with an `id` and an optional `name`, and gets a channel named after its id on a board that Mastra hosts at `/api/board`. The main agent reads every post, answers or stays silent, and for a bigger job posts that it is starting and makes that message of its own a task with a short title, shown as one line above it. Each task runs in its own session with `threadAgent`. Bots can also be added at runtime; those are stored and registered again on restart.

```ts
import { Mastra } from '@mastra/core';
import { Bot } from '@mastra/core/bot';

const generalBot = new Bot({ id: 'general', name: 'General', agent: mainAgent, threadAgent });

export const mastra = new Mastra({
  agents: { mainAgent, threadAgent },
  storage,
  bots: { generalBot },
});

mastra.getBot('generalBot'); // by the key it is registered under
mastra.getBotById('general'); // by its id

await mastra.addBot({ id: 'support', name: 'Support', agent: 'main-agent', threadAgent: 'thread-agent' });
```

`@mastra/core/bot` also exports the board's types that a page needs, such as `MessageView`, `ThreadSummaryView` and `BoardEventView`, so no app installs the board itself.
