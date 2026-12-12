---
'@mastra/react': minor
'@mastra/server-adapters-test-suite': patch
'@mastra/client-js': patch
'@mastra/hono': patch
'@mastra/server': patch
'@mastra/core': patch
'mastra': patch
---

Added `useBotChat` for a bot's channel or one task's thread, and `useBots` and `useBotTasks` under `@mastra/react/hooks/bots`. Messages stay live through one feed per bot, and a message you send shows at once as pending.

```tsx
import { useBotChat } from '@mastra/react';
import { useBotTasks } from '@mastra/react/hooks/bots';

const { messages, pending, sendMessage, isRunning, cancelRun } = useBotChat({ botId: 'general' });
const thread = useBotChat({ botId: 'general', taskId: '52' });
const { data: tasks, createTask, completeTask } = useBotTasks({ botId: 'general' });
```
