import { Mastra } from '@mastra/core/mastra';
import { describe, expect, it, vi } from 'vitest';
import { HTTPException } from '../http-exception';
import { ABORT_BOT_ROUTE, CREATE_BOT_ROUTE, LIST_BOTS_ROUTE } from './bots';

vi.mock('@mastra/core/features', async importOriginal => {
  const { coreFeatures } = await importOriginal<typeof import('@mastra/core/features')>();
  return { coreFeatures: new Set([...coreFeatures].filter(feature => feature !== 'bots')) };
});

const call = (route: { handler: (args: any) => Promise<any> }, args: Record<string, unknown>) => route.handler(args);

describe('Bot routes on a @mastra/core without bots', () => {
  const mastra = new Mastra({ logger: false });

  it.each([
    ['list', LIST_BOTS_ROUTE, {}],
    ['create', CREATE_BOT_ROUTE, { id: 'support', agent: 'main-agent', threadAgent: 'thread-agent' }],
    ['abort', ABORT_BOT_ROUTE, { botId: 'general' }],
  ])('answers the %s route with 501', async (_name, route, args) => {
    const error = await call(route, { mastra, ...args }).catch(caught => caught);
    expect(error).toBeInstanceOf(HTTPException);
    expect(error).toMatchObject({ status: 501, message: 'Bots need a newer @mastra/core.' });
  });
});
