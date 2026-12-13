import { z } from 'zod/v4';

export const botIdPathParams = z.object({
  botId: z.string().describe('The bot id, which is also its channel on the board'),
});

const botSchema = z.object({
  id: z.string().describe('The bot id, which is also its channel on the board'),
  name: z.string().optional().describe('What Studio shows for the bot; the id when absent'),
  agent: z.string().describe('Id of the agent that runs the main session'),
  threadAgent: z.string().describe('Id of the agent that runs every task session'),
});

export const listBotsResponseSchema = z.array(botSchema);

export const createBotBodySchema = botSchema.extend({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]*$/)
    .describe('The bot id, which is also its channel on the board: lowercase letters, digits, `_` and `-`'),
});

export const createBotResponseSchema = botSchema;

export const abortBotBodySchema = z.object({
  taskId: z.string().optional().describe("The task whose session to stop; without it, the bot's main session"),
});

export const abortBotResponseSchema = z.object({
  aborted: z.boolean().describe('Whether a running turn was stopped'),
});
