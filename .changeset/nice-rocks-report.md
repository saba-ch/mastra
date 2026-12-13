---
'@mastra/react': minor
---

Added `useBotChat` for a bot's channel or one task's thread, and `useBots` (each bot's id and name) and `useBotTasks` under `@mastra/react/hooks/bots`. Messages stay live through one feed per bot, and a message you send shows at once as pending. Needs `@mastra/core` 1.90.0 or later.

```tsx
import { useBotChat } from '@mastra/react';
import { useBotTasks } from '@mastra/react/hooks/bots';

const channel = useBotChat({ botId: 'general' }); // messages, pending, sendMessage, isRunning, typing, cancelRun, error
const thread = useBotChat({ botId: 'general', taskId: '52' }); // thread.message is the task's own message
const { data: tasks, createTask, completeTask } = useBotTasks({ botId: 'general' }); // await completeTask(taskId)
if (channel.isLoading) return <Spinner />;
```
