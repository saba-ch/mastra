---
'@mastra/server': minor
'@mastra/server-adapters-test-suite': patch
'@mastra/client-js': patch
'@mastra/hono': patch
'@mastra/react': patch
'@mastra/core': patch
'mastra': patch
---

Added the bot routes: `GET /api/bots` lists the bots, `POST /api/bots` adds one at runtime from the ids of two agents, and `POST /api/bots/:botId/abort` stops a running turn in the channel or, with `taskId`, in a task's thread. They are mounted by default and answer 501 on a `@mastra/core` without bots.
