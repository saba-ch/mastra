---
'@mastra/playground-ui': minor
---

Added the Bots view's components under `@mastra/playground-ui/domains/bots/*`: a bot's channel with each task as one line above the bot's message that starts it (`MessageList`, `ThreadItem`), a task's thread (`ThreadPanel`) and the task list with Add task (`TasksPanel`, `AddTask`). They take what `useBotChat` and `useBotTasks` return, so an app can show a bot's channel as Studio does.

```tsx
import { MessageList } from '@mastra/playground-ui/domains/bots/message-list';
import { useBotChat } from '@mastra/react';

const channel = useBotChat({ botId: 'general' });
if (!channel.me) return null;
return <MessageList {...channel} me={channel.me} taskHref={id => `/bots/general/tasks/${id}`} welcome="General" />;
```

`AgentPanelLayout` takes `onRightClose`: on mobile its right drawer then opens whenever `rightSlot` is set, and closing it calls `onRightClose`.

`ChatShell.Dock` takes `landing` (`'center'` or `'bottom'`): before the first message the composer leaves the bottom edge and sits under a greeting, as on the agent chat page, which now uses it too.

`Message` takes `bubble`: an assistant message drawn in the user's bubble, on the left.
