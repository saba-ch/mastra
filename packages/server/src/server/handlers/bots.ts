import { coreFeatures } from '@mastra/core/features';

import { HTTPException } from '../http-exception';
import {
  abortBotBodySchema,
  abortBotResponseSchema,
  botIdPathParams,
  createBotBodySchema,
  createBotResponseSchema,
  listBotsResponseSchema,
} from '../schemas/bots';
import { createRoute } from '../server-adapter/routes/route-builder';

import { handleError } from './error';

export const LIST_BOTS_ROUTE = createRoute({
  method: 'GET',
  path: '/bots',
  responseType: 'json',
  responseSchema: listBotsResponseSchema,
  summary: 'List bots',
  description:
    'Returns the registered bots, from code and created at runtime, with their names and the ids of their two agents.',
  tags: ['Bots'],
  requiresAuth: true,
  handler: async ({ mastra }) => {
    if (!coreFeatures.has('bots')) throw new HTTPException(501, { message: 'Bots need a newer @mastra/core.' });
    try {
      return Object.values(mastra.listBots()).map(bot => ({
        id: bot.id,
        name: bot.name,
        agent: bot.agent.id,
        threadAgent: bot.threadAgent.id,
      }));
    } catch (error) {
      return handleError(error, 'Error listing bots');
    }
  },
});

export const CREATE_BOT_ROUTE = createRoute({
  method: 'POST',
  path: '/bots',
  responseType: 'json',
  bodySchema: createBotBodySchema,
  responseSchema: createBotResponseSchema,
  summary: 'Create a bot',
  description:
    'Adds a bot from the ids of two registered agents and stores it, so it is registered again after a restart. 400 when the Mastra config has no `bots`, 409 when the id is taken.',
  tags: ['Bots'],
  requiresAuth: true,
  handler: async ({ mastra, id, name, agent, threadAgent }) => {
    if (!coreFeatures.has('bots')) throw new HTTPException(501, { message: 'Bots need a newer @mastra/core.' });
    try {
      await mastra.addBot({ id, name, agent, threadAgent });
      return { id, name, agent, threadAgent };
    } catch (error) {
      return handleError(error, 'Error creating bot');
    }
  },
});

export const ABORT_BOT_ROUTE = createRoute({
  method: 'POST',
  path: '/bots/:botId/abort',
  responseType: 'json',
  pathParamSchema: botIdPathParams,
  bodySchema: abortBotBodySchema,
  responseSchema: abortBotResponseSchema,
  summary: "Stop a bot's running turn",
  description:
    "Stops the running turn of a task's session, or of the bot's main session without `taskId`. Nothing is posted and the agent is not told.",
  tags: ['Bots'],
  requiresAuth: true,
  handler: async ({ mastra, botId, taskId }) => {
    if (!coreFeatures.has('bots')) throw new HTTPException(501, { message: 'Bots need a newer @mastra/core.' });
    try {
      const bot = mastra.getBotById(botId);
      const resourceId = `bot:${bot.id}`;
      const agent = taskId ? bot.threadAgent : bot.agent;
      const threadId = taskId ? `${resourceId}:${taskId}` : resourceId;
      return { aborted: await agent.__abortThreadStreamAcrossProcesses({ resourceId, threadId }) };
    } catch (error) {
      return handleError(error, 'Error stopping a bot turn');
    }
  },
});
