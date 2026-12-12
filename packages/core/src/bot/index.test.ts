import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MockLanguageModelV2, convertArrayToReadableStream } from '@internal/ai-sdk-v5/test';
import type { Board } from '@vercel/board';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Agent } from '../agent';
import { Mastra } from '../mastra';
import { MockMemory } from '../memory/mock';
import { InMemoryStore } from '../storage/mock';
import { Bot } from '.';

// Each session's model answers by what it was last sent: a wake gets `wake`, a tool result gets `result`.
type Answer = { tool: string; input: Record<string, string> } | { text: string } | Error;

function scriptedAgent(id: string, storage: InMemoryStore, wake: Answer, result: Answer = { text: '' }) {
  const answer = (value: Answer) => {
    if (value instanceof Error) throw value;
    const parts =
      'tool' in value
        ? [
            {
              type: 'tool-call',
              toolCallId: crypto.randomUUID(),
              toolName: value.tool,
              input: JSON.stringify(value.input),
            },
          ]
        : [
            { type: 'text-start', id: 't' },
            { type: 'text-delta', id: 't', delta: value.text },
            { type: 'text-end', id: 't' },
          ];
    return {
      rawCall: { rawPrompt: null, rawSettings: {} },
      warnings: [],
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        ...parts,
        {
          type: 'finish',
          finishReason: 'tool' in value ? 'tool-calls' : 'stop',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      ] as any[]),
    };
  };
  const model = new MockLanguageModelV2({
    doStream: async ({ prompt }) => answer(prompt.at(-1)?.role === 'tool' ? result : wake),
  });
  return new Agent({
    id,
    name: id,
    instructions: 'You work for the acme team.',
    model,
    maxRetries: 0,
    memory: new MockMemory({ storage }),
  });
}

const storage = new InMemoryStore();
const agents = {
  wakesMain: scriptedAgent('wakes-main', storage, { tool: 'no_reply', input: { reason: 'nothing to add' } }),
  wakesThread: scriptedAgent(
    'wakes-thread',
    storage,
    { tool: 'reply', input: { text: 'fixed the callback' } },
    { tool: 'no_reply', input: { reason: 'replied' } },
  ),
  quietMain: scriptedAgent('quiet-main', storage, { text: 'thinking out loud' }),
  quietThread: scriptedAgent('quiet-thread', storage, { text: 'working on it' }),
  brokenMain: scriptedAgent('broken-main', storage, { tool: 'no_reply', input: { reason: 'nothing to add' } }),
  brokenThread: scriptedAgent('broken-thread', storage, new Error('the provider is down')),
};

const until = { timeout: 15_000, interval: 100 };
let mastra: Mastra;
let board: Board;

const asPerson = async (path: string, body: Record<string, unknown>) => {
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

const session = async (threadId: string) =>
  JSON.stringify((await (await storage.getStore('memory'))!.listMessages({ threadId, perPage: false })).messages);

// The board keeps its own event ids from crypto.randomUUID, which the shared setup makes restart for every test.
beforeEach(() => {
  vi.restoreAllMocks();
});

beforeAll(async () => {
  process.chdir(mkdtempSync(join(tmpdir(), 'mastra-bot-')));
  mastra = new Mastra({
    storage,
    agents,
    bots: {
      wakes: new Bot({ agent: agents.wakesMain, threadAgent: agents.wakesThread }),
      quiet: new Bot({ agent: agents.quietMain, threadAgent: agents.quietThread }),
      broken: new Bot({ agent: agents.brokenMain, threadAgent: agents.brokenThread }),
    },
  });
  board = (await mastra.getBoard())!;
  // A bot with no stored cursor follows its channel from the board's head, so posts wait until each loop is reading.
  const memory = (await storage.getStore('memory'))!;
  await vi.waitFor(
    async () =>
      expect(
        await Promise.all(['wakes', 'quiet', 'broken'].map(bot => memory.getThreadById({ threadId: `bot:${bot}` }))),
      ).not.toContain(null),
    until,
  );
  await new Promise(resolve => setTimeout(resolve, 1000));
});

describe('Bot', () => {
  describe('what wakes a session', () => {
    it('a person’s post reaches the main session, under the name the person signed in with, spaces as dashes', async () => {
      const { message } = await asPerson('/messages', { channel: 'wakes', text: 'the login page redirects twice' });

      await vi.waitFor(
        async () =>
          expect(await session('bot:wakes')).toContain(`[${message.id}] Ада-Lovelace: the login page redirects twice`),
        until,
      );
    });

    it('a task a person adds starts its own task session, and the bot’s reply there reaches the main session', async () => {
      const { task } = await asPerson('/tasks', { channel: 'wakes', text: 'fix the login redirect' });

      await vi.waitFor(
        async () =>
          expect(await session(`bot:wakes:${task.id}`)).toContain(
            'Task added by Ада-Lovelace:\\nfix the login redirect',
          ),
        until,
      );
      await vi.waitFor(
        async () =>
          expect(await session('bot:wakes')).toContain(
            `thread \\"fix the login redirect\\" (${task.id}): fixed the callback`,
          ),
        until,
      );
    });

    it('a person’s reply under a task reaches that task’s session; a reply under a plain message reaches nobody', async () => {
      const { task } = await asPerson('/tasks', { channel: 'wakes', text: 'update the changelog' });
      const plain = await asPerson('/messages', { channel: 'wakes', text: 'lunch at noon?' });
      await asPerson('/messages', { re: plain.message.id, text: 'yes, the usual place' });
      const reply = await asPerson('/messages', { re: task.id, text: 'mention the redirect fix too' });

      await vi.waitFor(
        async () =>
          expect(await session(`bot:wakes:${task.id}`)).toContain(
            `[${reply.message.id}] Ада-Lovelace: mention the redirect fix too`,
          ),
        until,
      );
      expect(await session('bot:wakes')).not.toContain('yes, the usual place');
      expect(await session(`bot:wakes:${plain.message.id}`)).toBe('[]');
    });
  });

  describe('one turn', () => {
    it('a main turn that ends without post_message or no_reply is nudged twice, then ends silent with its labels cleared', async () => {
      const { message } = await asPerson('/messages', { channel: 'quiet', text: 'any update on the release?' });

      await vi.waitFor(async () => {
        const { message: post } = await board.thread(message.id, { limit: 1 });
        expect((await session('bot:quiet')).match(/called neither post_message nor no_reply/g)).toHaveLength(2);
        expect(post.labels).toEqual({});
      }, until);
      const { threads } = await board.threads({ channel: 'quiet' });
      expect(threads).toHaveLength(1);
    });

    it('a task turn that ends while its task is claimed leaves the task waiting for a reply', async () => {
      const { task } = await asPerson('/tasks', { channel: 'quiet', text: 'draft the release notes' });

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
      const { task } = await asPerson('/tasks', { channel: 'broken', text: 'rotate the api keys' });

      await vi.waitFor(
        async () =>
          expect(await session('bot:broken')).toContain(
            `[${task.id}] thread \\"rotate the api keys\\" (${task.id}): turn failed`,
          ),
        until,
      );
    });
  });

  describe('bots added at runtime', () => {
    const restartAgents = () => ({
      wakesMain: scriptedAgent('wakes-main', storage, { tool: 'no_reply', input: { reason: 'nothing to add' } }),
      wakesThread: scriptedAgent('wakes-thread', storage, { tool: 'no_reply', input: { reason: 'nothing to add' } }),
    });
    const restarted: Mastra[] = [];
    afterAll(async () => {
      for (const instance of restarted) await instance.stopWorkers();
    });

    it('is stored and registered again at start, and a bot from code with the same id wins', async () => {
      await mastra.addBot({ id: 'support', agent: 'wakes-main', threadAgent: 'wakes-thread' });
      expect(mastra.getBot('support').agent).toBe(agents.wakesMain);

      const fromStorage = new Mastra({ storage, agents: restartAgents() });
      restarted.push(fromStorage);
      await fromStorage.startWorkers();
      expect(Object.keys(fromStorage.listBots())).toEqual(['support']);
      expect(fromStorage.getBot('support').threadAgent.id).toBe('wakes-thread');

      const inCode = restartAgents();
      const codeBot = new Bot({ agent: inCode.wakesThread, threadAgent: inCode.wakesMain });
      const fromCode = new Mastra({ storage, agents: inCode, bots: { support: codeBot } });
      restarted.push(fromCode);
      await fromCode.startWorkers();
      expect(fromCode.getBot('support')).toBe(codeBot);
    });
  });
});
