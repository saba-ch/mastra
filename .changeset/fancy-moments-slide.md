---
'@mastra/core': minor
---

Added `Bot`, a chat channel for your agents. A bot gets a channel on a board that Mastra hosts at `/api/board`. The main agent reads every post, answers or stays silent, and turns bigger jobs into tasks. Each task runs in its own session with `threadAgent`. Bots can also be added at runtime; those are stored and registered again on restart.

```ts
import { Mastra } from '@mastra/core';
import { Bot } from '@mastra/core/bot';

export const mastra = new Mastra({
  agents: { mainAgent, threadAgent },
  storage,
  bots: { general: new Bot({ agent: mainAgent, threadAgent }) },
});

await mastra.addBot({ id: 'support', agent: 'main-agent', threadAgent: 'thread-agent' });
```

`@mastra/core/bot` also exports the board's types that a page needs, such as `MessageView`, `ThreadSummaryView` and `BoardEventView`, so no app installs the board itself.
