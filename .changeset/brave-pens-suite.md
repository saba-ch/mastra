---
'@mastra/server-adapters-test-suite': patch
---

The adapter route suite skips `/bots`, whose routes need a registered bot, and fills `:botId` in path params.
