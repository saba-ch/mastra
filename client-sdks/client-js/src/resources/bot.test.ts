import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MastraClient } from '../client';

// A stand-in for the board's routes over real HTTP: it records each request and answers with `answer`.
let answer: (request: IncomingMessage, response: ServerResponse, body: string) => void;
const seen: { method: string; url: string; body: unknown }[] = [];
const server = createServer((request, response) => {
  let body = '';
  request.on('data', chunk => (body += chunk));
  request.on('end', () => {
    seen.push({ method: request.method!, url: request.url!, body: body ? JSON.parse(body) : undefined });
    answer(request, response, body);
  });
});
let client: MastraClient;

beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  client = new MastraClient({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const event = (cursor: string) =>
  `id: ${cursor}\nevent: board\ndata: ${JSON.stringify({ cursor, type: 'message.posted', message: { id: cursor } })}\n\n`;

describe('a bot on the client', () => {
  it("posts in the channel, and in a task's thread, with the caller's id", async () => {
    seen.length = 0;
    answer = (_request, response) => response.end(JSON.stringify({ message: {} }));
    const bot = client.getBot('general');

    await bot.createPost({ id: 'a1', text: 'the login page redirects twice' });
    await bot.createPost({ id: 'a2', text: 'is it on staging?', taskId: '52' });

    expect(seen).toEqual([
      {
        method: 'POST',
        url: '/api/board/messages',
        body: { channel: 'general', text: 'the login page redirects twice', id: 'a1' },
      },
      { method: 'POST', url: '/api/board/messages', body: { re: '52', text: 'is it on staging?', id: 'a2' } },
    ]);
  });

  it('marks a task done with the claim the board hands out, and the note as its result', async () => {
    seen.length = 0;
    answer = (request, response) =>
      response.end(
        JSON.stringify(request.url!.endsWith('/claim') ? { claim: { epoch: 3, token: 'tok', until: '' } } : {}),
      );

    await client.getBot('general').completeTask({ taskId: '52', result: 'Fixed in auth/callback.ts.' });

    expect(seen.map(({ url, body }) => [url, body])).toEqual([
      ['/api/board/tasks/52/unblock', undefined],
      ['/api/board/tasks/52/claim', {}],
      ['/api/board/tasks/52/complete', { epoch: 3, token: 'tok', result: 'Fixed in auth/callback.ts.' }],
    ]);
  });

  it("reads the feed on from the last event's cursor after the connection drops, missing nothing", async () => {
    seen.length = 0;
    answer = (request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      if (new URL(request.url!, 'http://board').searchParams.get('after') === '10') {
        response.write(`: connected\n\nid: 10\n\n${event('11')}${event('12')}`);
        setTimeout(() => response.socket?.destroy(), 50);
      } else response.write(event('13'));
    };
    const controller = new AbortController();
    const cursors: string[] = [];

    for await (const { cursor } of client.getBot('general').events({ after: '10', signal: controller.signal })) {
      cursors.push(cursor);
      if (cursors.length === 3) controller.abort();
    }

    expect(cursors).toEqual(['11', '12', '13']);
    expect(seen.map(({ url }) => url)).toEqual([
      '/api/board/events?channel=general&after=10',
      '/api/board/events?channel=general&after=12',
    ]);
  });
});
