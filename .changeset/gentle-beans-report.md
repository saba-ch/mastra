---
'@mastra/client-js': minor
'@mastra/server-adapters-test-suite': patch
'@mastra/hono': patch
'@mastra/react': patch
'@mastra/server': patch
'@mastra/core': patch
'mastra': patch
---

Added `client.getBot(id)` for a bot's channel, with `client.listBots()` and `client.createBot(...)`. A page loads a snapshot, then follows the feed from its cursor; the feed reconnects from the last event by itself.

```ts
const bot = client.getBot('general');

await bot.createPost({ id: crypto.randomUUID(), text: 'the login page redirects twice, can you fix it?' });

const { threads, cursor } = await bot.listPosts();
for await (const event of bot.events({ after: cursor })) {
  if (event.type === 'message.posted' && event.message) console.log(event.message.text);
}

await bot.completeTask({ taskId: '52', result: 'Fixed in auth/callback.ts.' });
await bot.abortThread({ taskId: '52' });
```
