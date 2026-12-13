import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createOpenAI } from '@ai-sdk/openai-v5';
import { LLMock } from '@copilotkit/aimock';
import type { Board } from '@vercel/board';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Agent } from '../agent';
import { Mastra } from '../mastra';
import { MockMemory } from '../memory/mock';
import type { MemoryStorage } from '../storage/domains/memory/base';
import { InMemoryStore } from '../storage/mock';
import { Bot } from '.';

// Every session's model is served over HTTP by aimock, scripted by model id: `<bot>-main` and `<bot>-thread`.
const llm = new LLMock({ port: 0 });
const storage = new InMemoryStore();
const until = { timeout: 15_000, interval: 100 };
let openai: ReturnType<typeof createOpenAI>;
let mastra: Mastra;
let board: Board;
let memory: MemoryStorage;

const agent = (id: string) =>
  new Agent({
    id,
    name: id,
    instructions: 'You work for the acme team.',
    model: openai(id),
    maxRetries: 0,
    memory: new MockMemory({ storage }),
  });

const asAda = async (path: string, body: Record<string, unknown>) => {
  const response = await board.fetch(
    new Request(`http://localhost:4111/api/board${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-mastra-user': encodeURIComponent(JSON.stringify({ id: 'ada', name: 'Ада Lovelace' })),
      },
      body: JSON.stringify({ id: crypto.randomUUID(), ...body }),
    }),
  );
  return (await response.json()) as { message: { id: string }; task: { id: string } };
};

// The board keeps its own event ids from crypto.randomUUID, which the shared setup makes restart for every test.
beforeEach(() => {
  vi.restoreAllMocks();
});

beforeAll(async () => {
  process.chdir(mkdtempSync(join(tmpdir(), 'mastra-bot-')));
  memory = (await storage.getStore('memory'))!;
  await llm.start();
  openai = createOpenAI({ apiKey: 'aimock-test-key', baseURL: `${llm.url.replace(/\/+$/, '')}/v1` });
  const noReply = { toolCalls: [{ name: 'no_reply', arguments: '{"reason":"nothing to add"}' }] };
  llm.on({ model: 'wakes-main' }, noReply);
  llm.on(
    { model: 'wakes-thread', hasToolResult: false },
    { toolCalls: [{ name: 'reply', arguments: '{"text":"fixed the callback"}' }] },
  );
  llm.on({ model: 'wakes-thread', hasToolResult: true }, noReply);
  llm.on({ model: /^quiet-/ }, { content: 'thinking out loud' });
  llm.on({ model: 'broken-main' }, noReply);
  llm.on({ model: 'tasks-main' }, request => {
    const turn = request.messages.slice(request.messages.findLastIndex(message => message.role === 'user'));
    const said = JSON.stringify(turn);
    const asked = /\[(\w+)\]/.exec(JSON.stringify(turn[0]!.content))![1];
    const steps = said.includes('thanks')
      ? [{ name: 'post_message', arguments: '{"text":"Done."}' }, noReply.toolCalls[0]!]
      : [
          { name: 'post_message', arguments: '{"text":"On it. I started a thread for this."}' },
          {
            name: 'create_task',
            arguments: JSON.stringify({
              message_id: /Posted message (\w+)/.exec(said)?.[1],
              title: 'Fix the login redirect',
            }),
          },
          {
            name: 'start_thread',
            arguments: JSON.stringify({
              task_id: /Added task (\w+)/.exec(said)?.[1],
              brief: 'Find why the login page redirects twice.',
              context_message_ids: [asked],
            }),
          },
          noReply.toolCalls[0]!,
        ];
    return { toolCalls: [steps[turn.filter(message => message.role === 'tool').length]!] };
  });
  llm.on({ model: 'tasks-thread' }, noReply);
  llm.on({ model: 'broken-thread' }, { error: { message: 'the provider is down' }, status: 500 });

  const agents = Object.fromEntries(
    ['wakes', 'quiet', 'broken', 'tasks'].flatMap(bot => [`${bot}-main`, `${bot}-thread`]).map(id => [id, agent(id)]),
  );
  mastra = new Mastra({
    storage,
    agents,
    bots: Object.fromEntries(
      ['wakes', 'quiet', 'broken', 'tasks'].map(bot => [
        `${bot}Bot`,
        new Bot({ id: bot, agent: agents[`${bot}-main`]!, threadAgent: agents[`${bot}-thread`]! }),
      ]),
    ),
  });
  board = await mastra.getBoard();
  await mastra.startWorkers();
});

afterAll(async () => {
  await mastra.stopWorkers();
  await llm.stop();
});

describe('Bot', () => {
  describe('what wakes a session', () => {
    it('a person’s post reaches the main session, under the name the person signed in with, spaces as dashes', async () => {
      const { message } = await asAda('/messages', { channel: 'wakes', text: 'the login page redirects twice' });

      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: 'bot:wakes', perPage: false })).messages),
          ).toContain(`[${message.id}] Ада-Lovelace: the login page redirects twice`),
        until,
      );
    });

    it('a task a person adds starts its own task session, and the bot’s reply there reaches the main session', async () => {
      const { task } = await asAda('/tasks', { channel: 'wakes', text: 'fix the login redirect' });

      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: `bot:wakes:${task.id}`, perPage: false })).messages),
          ).toContain('Task added by Ада-Lovelace:\\nfix the login redirect'),
        until,
      );
      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: 'bot:wakes', perPage: false })).messages),
          ).toContain(`thread \\"fix the login redirect\\" (${task.id}): fixed the callback`),
        until,
      );
    });

    it('a person’s reply under a task reaches that task’s session; a reply under a plain message reaches nobody', async () => {
      const { task } = await asAda('/tasks', { channel: 'wakes', text: 'update the changelog' });
      const plain = await asAda('/messages', { channel: 'wakes', text: 'lunch at noon?' });
      await asAda('/messages', { re: plain.message.id, text: 'yes, the usual place' });
      const reply = await asAda('/messages', { re: task.id, text: 'mention the redirect fix too' });

      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: `bot:wakes:${task.id}`, perPage: false })).messages),
          ).toContain(`[${reply.message.id}] Ада-Lovelace: mention the redirect fix too`),
        until,
      );
      expect(
        JSON.stringify((await memory.listMessages({ threadId: 'bot:wakes', perPage: false })).messages),
      ).not.toContain('yes, the usual place');
      expect(
        JSON.stringify(
          (await memory.listMessages({ threadId: `bot:wakes:${plain.message.id}`, perPage: false })).messages,
        ),
      ).toBe('[]');
    });

    it('a person’s reply under a canceled task reaches its session, which answers without reopening the task', async () => {
      const { task } = await asAda('/tasks', { channel: 'wakes', text: 'archive the old builds' });
      await vi.waitFor(
        async () =>
          expect((await board.thread(task.id, { limit: 1 })).message.labels).toEqual({ 'board.task': 'blocked' }),
        until,
      );
      await asAda(`/tasks/${task.id}/cancel`, { reason: 'not needed' });
      await asAda('/messages', { re: task.id, text: 'never mind, keep them' });

      await vi.waitFor(async () => {
        const { message, replies } = await board.thread(task.id);
        expect(replies.filter(reply => reply.text === 'fixed the callback')).toHaveLength(2);
        expect(message.labels).toEqual({ 'board.task': 'canceled' });
      }, until);
      expect(
        JSON.stringify((await memory.listMessages({ threadId: 'bot:wakes', perPage: false })).messages),
      ).not.toContain(`(${task.id}): turn failed`);
    });
  });

  describe('one turn', () => {
    it('a main turn that ends without post_message or no_reply is nudged twice, then ends silent with its labels cleared', async () => {
      const { message } = await asAda('/messages', { channel: 'quiet', text: 'any update on the release?' });

      await vi.waitFor(async () => {
        const { message: post } = await board.thread(message.id, { limit: 1 });
        expect(
          JSON.stringify((await memory.listMessages({ threadId: 'bot:quiet', perPage: false })).messages).match(
            /called neither post_message nor no_reply/g,
          ),
        ).toHaveLength(2);
        expect(post.labels).toEqual({});
      }, until);
      const { threads } = await board.threads({ channel: 'quiet' });
      expect(threads).toHaveLength(1);
    });

    it('a task turn that ends while its task is claimed leaves the task waiting for a reply', async () => {
      const { task } = await asAda('/tasks', { channel: 'quiet', text: 'draft the release notes' });

      await vi.waitFor(async () => {
        const { message } = await board.thread(task.id, { limit: 1 });
        expect(message.task).toMatchObject({
          state: 'blocked',
          blocked: { kind: 'needs_input', reason: 'Waiting for a reply.' },
        });
        expect(message.labels).toEqual({ 'board.task': 'blocked' });
      }, until);
    });

    it('a failed task turn reaches the main session as turn failed', async () => {
      const { task } = await asAda('/tasks', { channel: 'broken', text: 'rotate the api keys' });

      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: 'bot:broken', perPage: false })).messages),
          ).toContain(`[${task.id}] thread \\"rotate the api keys\\" (${task.id}): turn failed`),
        until,
      );
    });
  });

  describe('a task the main session makes', () => {
    it("is the bot's own post, with a title; the asking message stays plain and its words reach the task session", async () => {
      const asking = await asAda('/messages', {
        channel: 'tasks',
        text: 'the login page redirects twice, can you fix it?',
      });

      let task!: { id: string; text: string; labels: Record<string, string> };
      await vi.waitFor(async () => {
        ({ message: task } = (await board.tasks.list({ channel: 'tasks', state: 'all' })).tasks[0]!);
        expect(task).toMatchObject({
          text: 'On it. I started a thread for this.',
          labels: { title: 'Fix the login redirect' },
        });
        expect(
          JSON.stringify((await memory.listMessages({ threadId: `bot:tasks:${task.id}`, perPage: false })).messages),
        ).toContain('Messages copied word for word:\\n[Ада-Lovelace');
      }, until);
      expect(
        JSON.stringify((await memory.listMessages({ threadId: `bot:tasks:${task.id}`, perPage: false })).messages),
      ).toContain('the login page redirects twice, can you fix it?');
      expect((await board.thread(asking.message.id, { limit: 1 })).message.task).toBeFalsy();

      await asAda('/messages', { channel: 'tasks', text: 'thanks!' });
      await vi.waitFor(async () => {
        const { threads } = await board.threads({ channel: 'tasks' });
        expect(threads.map(({ message }) => message.text)).toContain('Done.');
      }, until);
      const { threads } = await board.threads({ channel: 'tasks' });
      expect(
        threads
          .filter(({ message }) => message.author?.kind !== 'person')
          .map(({ message }) => message.text)
          .toSorted(),
      ).toEqual(['Done.', 'On it. I started a thread for this.']);
      expect((await board.tasks.list({ channel: 'tasks', state: 'all' })).tasks).toHaveLength(1);
    });
  });

  describe('bots added at runtime', () => {
    const restarted: Mastra[] = [];
    afterAll(async () => {
      for (const instance of restarted) await instance.stopWorkers();
    });

    it('answers at once, is registered again with its name at the next start, and a bot from code with the same id wins', async () => {
      await mastra.addBot({ id: 'support', name: 'Support', agent: 'wakes-main', threadAgent: 'wakes-thread' });
      const { message } = await asAda('/messages', { channel: 'support', text: 'is the status page up?' });
      await vi.waitFor(
        async () =>
          expect(
            JSON.stringify((await memory.listMessages({ threadId: 'bot:support', perPage: false })).messages),
          ).toContain(`[${message.id}] Ада-Lovelace: is the status page up?`),
        until,
      );
      await mastra.stopWorkers();

      const fromStorage = new Mastra({
        storage,
        agents: { main: agent('wakes-main'), thread: agent('wakes-thread') },
        bots: {},
      });
      restarted.push(fromStorage);
      await fromStorage.startWorkers();
      expect(fromStorage.getBotById('support')).toMatchObject({ id: 'support', name: 'Support' });
      expect(fromStorage.getBotById('support').threadAgent.id).toBe('wakes-thread');
      await fromStorage.stopWorkers();

      const codeBot = new Bot({ id: 'support', agent: agent('wakes-thread'), threadAgent: agent('wakes-main') });
      const fromCode = new Mastra({
        storage,
        agents: { main: agent('wakes-main'), thread: agent('wakes-thread') },
        bots: { supportBot: codeBot },
      });
      restarted.push(fromCode);
      await fromCode.startWorkers();
      expect(fromCode.listBots()).toEqual({ supportBot: codeBot });
      expect(fromCode.getBotById('support')).toBe(codeBot);
      await expect(
        fromCode.addBot({ id: 'support', agent: 'wakes-main', threadAgent: 'wakes-thread' }),
      ).rejects.toMatchObject({ id: 'MASTRA_ADD_BOT_DUPLICATE_KEY' });
    });

    it('two bots in the config with the same id are refused', () => {
      const [main, thread] = [agent('wakes-main'), agent('wakes-thread')];
      expect(
        () =>
          new Mastra({
            storage,
            agents: { main, thread },
            bots: {
              generalBot: new Bot({ id: 'general', agent: main, threadAgent: thread }),
              otherBot: new Bot({ id: 'general', agent: main, threadAgent: thread }),
            },
          }),
      ).toThrow(expect.objectContaining({ id: 'MASTRA_ADD_BOT_DUPLICATE_KEY' }));
    });

    it('a stored bot whose agent is gone is skipped, and the rest still start', async () => {
      const fromStorage = new Mastra({ storage, agents: { main: agent('wakes-main') }, bots: {} });
      restarted.push(fromStorage);

      await fromStorage.startWorkers();

      expect(fromStorage.listBots()).toEqual({});
    });
  });
});
