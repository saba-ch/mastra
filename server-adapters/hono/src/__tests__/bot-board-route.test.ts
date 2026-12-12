import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Mastra } from '@mastra/core';
import { SimpleAuth } from '@mastra/core/server';
import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';

import { MastraServer } from '../index';

// A Mastra with `bots` mounts its board at `<apiPrefix>/board/*` and posts as the user its auth signed in.
describe('the board route of a Mastra with bots', () => {
  const app = new Hono();

  beforeAll(async () => {
    process.chdir(mkdtempSync(join(tmpdir(), 'mastra-board-route-')));
    const mastra = new Mastra({
      logger: false,
      bots: {},
      server: {
        auth: new SimpleAuth({
          tokens: { 'ada-token': { id: 'ada', name: 'Ада Lovelace' }, 'nameless-token': { name: 'nobody' } },
        }),
      },
    });
    await new MastraServer({ app, mastra }).init();
    await (await mastra.getBoard()).createChannel('general');
  });

  it('a signed-in user whose name is not ASCII and has a space posts as themselves', async () => {
    const response = await app.request('/api/board/messages', {
      method: 'POST',
      headers: { authorization: 'Bearer ada-token', 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'general', text: 'the deploy is green', id: 'ada-post' }),
    });

    expect(response.status).toBe(201);
    const { message } = await response.json();
    expect(message.by.actor).toBe('mastra:user:ada');
    expect(message.author.handle).toBe('Ада-Lovelace');
  });

  it('with auth configured, a request whose user has no id is refused', async () => {
    const response = await app.request('/api/board/messages', {
      method: 'POST',
      headers: { authorization: 'Bearer nameless-token', 'content-type': 'application/json' },
      body: JSON.stringify({ channel: 'general', text: 'posting as whom?', id: 'nameless-post' }),
    });

    expect(response.status).toBe(401);
  });
});
