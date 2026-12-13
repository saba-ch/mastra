import { MastraAuthBetterAuth } from '@mastra/auth-better-auth';
import { Mastra } from '@mastra/core';
import { Agent } from '@mastra/core/agent';
import { Bot } from '@mastra/core/bot';
import { MASTRA_THREAD_ID_KEY } from '@mastra/core/request-context';
import { Workspace } from '@mastra/core/workspace';
import { DockerSandbox } from '@mastra/docker';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';

const model = 'vercel/anthropic/claude-sonnet-5.5';

const workspace = new Workspace({
  sandbox: async ({ requestContext }) => {
    const sandbox = new DockerSandbox({
      id: requestContext.get(MASTRA_THREAD_ID_KEY) as string,
      image: 'node:22-slim',
    });
    await sandbox.start();
    return sandbox;
  },
  sandboxCacheKey: ({ requestContext }) => requestContext.get(MASTRA_THREAD_ID_KEY) as string,
});

const memory = new Memory({ options: { lastMessages: 200 } });

const mainAgent = new Agent({
  id: 'main-agent',
  name: 'Main agent',
  instructions: 'You work for the acme team.',
  model,
  memory,
});

const threadAgent = new Agent({
  id: 'thread-agent',
  name: 'Thread agent',
  instructions: 'You work for the acme team.',
  model,
  memory,
  workspace,
});

const generalBot = new Bot({ id: 'general', name: 'General', agent: mainAgent, threadAgent });

export const mastra = new Mastra({
  storage: new PostgresStore({ id: 'storage', connectionString: process.env.DATABASE_URL }),
  agents: { mainAgent, threadAgent },
  bots: { generalBot },
  server: process.env.BETTER_AUTH_SECRET
    ? {
        auth: new MastraAuthBetterAuth({
          auth: (await import('./auth')).auth,
          signUpEnabled: process.env.DISABLE_SIGN_UP !== 'true',
        }),
      }
    : undefined,
});
