---
'@mastra/server': minor
---

Added the bot routes: `GET /api/bots` lists the bots, `POST /api/bots` adds one at runtime from the ids of two agents, and `POST /api/bots/:botId/abort` stops a running turn in the channel or, with `taskId`, in a task's thread. They are mounted by default and answer 501 on a `@mastra/core` without bots.

```bash
curl http://localhost:4111/api/bots
# [{ "id": "general", "agent": "main-agent", "threadAgent": "thread-agent" }]

curl -X POST http://localhost:4111/api/bots \
  -H 'content-type: application/json' \
  -d '{ "id": "support", "agent": "main-agent", "threadAgent": "thread-agent" }'

curl -X POST http://localhost:4111/api/bots/general/abort \
  -H 'content-type: application/json' \
  -d '{ "taskId": "52" }'
# { "aborted": true }
```
