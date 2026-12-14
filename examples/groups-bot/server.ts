import { serve } from '@hono/node-server';
import { Agent } from '@mastra/core/agent';
import { Group } from '@mastra/core/conversation';
import { Mastra } from '@mastra/core/mastra';
import { MastraServer } from '@mastra/hono';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import { Hono } from 'hono';

const model = 'vercel/anthropic/claude-haiku-5.5';

const lead = new Agent({
  id: 'lead',
  name: 'Lead',
  model,
  memory: new Memory(),
  // Groups' turn prompt tells agents to complete tasks with team_task_update; here a person marks tasks done.
  defaultOptions: { activeTools: ['team_task_create', 'conversation_resolve'] },
  instructions: `You lead a team channel. People post in it, and every post comes to you.
- A quick question: answer it yourself in one or two plain sentences.
- A post that needs no answer from you (thanks, chit-chat, people talking to each other): output exactly PASS.
- A bigger job (writing something, research, a plan, a list, anything that takes more than a quick answer): call team_task_create with a short title as content and assignee "worker", and reply in one short sentence that you started a task for it.
In a task thread, after the worker posts its result, call conversation_resolve with one plain sentence for the channel saying the task is ready and what it found. Never create a task inside a thread.`,
});

const worker = new Agent({
  id: 'worker',
  name: 'Worker',
  model,
  memory: new Memory(),
  defaultOptions: { activeTools: [] },
  instructions: `You do the tasks the lead gives you, in a thread. Reply with the full result as plain text.`,
});

const mastra = new Mastra({
  storage: new PostgresStore({ id: 'groups-bot', connectionString: process.env.DATABASE_URL! }),
  agents: { lead, worker },
  groups: {
    bot: new Group({
      id: 'bot',
      name: 'Bot',
      participants: { lead, worker },
      router: ({ message }) => {
        if (message.role === 'human') return 'lead';
        // The worker only speaks in task threads: wake the lead there, so it resolves the thread into the channel.
        if (message.sender === 'worker') return 'lead';
        return [];
      },
    }),
  },
});

// Workaround for a Groups bug: branch() saves a thread with no title, and the column is NOT NULL.
const memory = (await mastra.getStorage()!.getStore('memory'))!;
const saveThread = memory.saveThread.bind(memory);
memory.saveThread = ({ thread }) => saveThread({ thread: { ...thread, title: thread.title ?? '' } });

// Without auth, the REST routes keep conversations under the resource 'studio'. Saving the same id again is an upsert.
await mastra.getGroup('bot', { resourceId: 'studio' }).createConversation({ id: 'channel', title: 'channel' });

const app = new Hono();
await new MastraServer({ app, mastra, prefix: '/api' }).init();
serve({ fetch: app.fetch, port: 4211, hostname: '127.0.0.1' }, () => console.log('ready on 127.0.0.1:4211'));
