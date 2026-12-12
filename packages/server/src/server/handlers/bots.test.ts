import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createOpenAI } from '@ai-sdk/openai-v5';
import { Agent } from '@mastra/core/agent';
import { Bot } from '@mastra/core/bot';
import { Mastra } from '@mastra/core/mastra';
import { MockMemory } from '@mastra/core/memory';
import { InMemoryStore } from '@mastra/core/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ABORT_BOT_ROUTE, CREATE_BOT_ROUTE, LIST_BOTS_ROUTE } from './bots';

const call = (route: { handler: (args: any) => Promise<any> }, args: Record<string, unknown>) => route.handler(args);

describe('the bot routes', () => {
  // The model never answers, so a woken session stays mid-turn until it is stopped.
  const model = createServer(() => {});
  let requests = 0;
  model.on('request', () => requests++);
  let mastra: Mastra;

  beforeAll(async () => {
    await new Promise<void>(resolve => model.listen(0, '127.0.0.1', resolve));
    const openai = createOpenAI({
      baseURL: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`,
      apiKey: 'test',
    });
    const agent = (id: string) =>
      new Agent({
        id,
        name: id,
        instructions: 'You work for the acme team.',
        model: openai.chat(id),
        memory: new MockMemory(),
      });
    const mainAgent = agent('main-agent');
    const threadAgent = agent('thread-agent');
    mastra = new Mastra({
      logger: false,
      storage: new InMemoryStore(),
      agents: { mainAgent, threadAgent },
      bots: { general: new Bot({ agent: mainAgent, threadAgent }) },
    });
  });

  afterAll(() => {
    model.closeAllConnections();
    model.close();
  });

  it('lists the bots from code and the ones created at runtime, by the ids of their agents', async () => {
    await call(CREATE_BOT_ROUTE, { mastra, id: 'support', agent: 'main-agent', threadAgent: 'thread-agent' });

    expect(await call(LIST_BOTS_ROUTE, { mastra })).toEqual([
      { id: 'general', agent: 'main-agent', threadAgent: 'thread-agent' },
      { id: 'support', agent: 'main-agent', threadAgent: 'thread-agent' },
    ]);
  });

  it('refuses a bot whose id is taken with 409', async () => {
    await expect(
      call(CREATE_BOT_ROUTE, { mastra, id: 'general', agent: 'main-agent', threadAgent: 'thread-agent' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("stops a task's running turn, and the main session's only without a task id", async () => {
    const threadAgent = mastra.getAgentById('thread-agent');
    await threadAgent.queueMessage('Task added by ada:\nfix the login redirect', {
      resourceId: 'bot:general',
      threadId: 'bot:general:52',
      ifIdle: { behavior: 'wake' },
    }).accepted;
    await expect.poll(() => requests).toBeGreaterThan(0);

    expect(await call(ABORT_BOT_ROUTE, { mastra, botId: 'general' })).toEqual({ aborted: false });
    expect(await call(ABORT_BOT_ROUTE, { mastra, botId: 'general', taskId: '52' })).toEqual({ aborted: true });
  });
});
