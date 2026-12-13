// @vitest-environment jsdom
import type { BoardEventView, MessageView, ThreadSummaryView } from '@mastra/core/bot';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { useBotTasks } from '../../hooks/bots';
import { server } from '../../test/msw-server';
import { makeWrapper, TEST_BASE_URL } from '../../test/render';
import { useBotChat } from '../use-bot-chat';

const board = `${TEST_BASE_URL}/api/board`;
const encoder = new TextEncoder();

const message = (id: string, fields: Partial<MessageView> = {}): MessageView =>
  ({
    id,
    channel: 'general',
    text: `message ${id}`,
    re: null,
    labels: {},
    version: Number(id),
    createdAt: new Date(Date.UTC(2026, 11, 12, 12, 0, Number(id))).toISOString(),
    by: { actor: 'mastra:user:user', principal: 'mastra:user:user', profile: null },
    ...fields,
  }) as MessageView;

const thread = (root: MessageView, replies = 0, last: MessageView | null = null): ThreadSummaryView => ({
  message: root,
  replies,
  last,
});

/** Serves the board's routes for the bot `general`; `send` writes an event into the open feed. */
const serveBoard = ({
  pages,
  threads = {},
}: {
  pages: Record<string, { threads: ThreadSummaryView[]; older: string | null }>;
  threads?: Record<string, { message: MessageView; replies: MessageView[] }>;
}) => {
  const feeds: { after: string | null; controller: ReadableStreamDefaultController<Uint8Array> }[] = [];
  const posts: unknown[] = [];
  let failNextPost = false;
  let answered = Promise.resolve();
  server.use(
    http.get(`${board}/me`, () => HttpResponse.json({ actor: 'mastra:user:user', handle: 'user' })),
    http.get(`${board}/threads`, ({ request }) =>
      HttpResponse.json({ ...pages[new URL(request.url).searchParams.get('before') ?? ''], cursor: '100' }),
    ),
    http.get(`${board}/messages/:id`, ({ params }) =>
      HttpResponse.json({ ...threads[params.id as string], cursor: '100' }),
    ),
    http.get(`${board}/events`, ({ request }) => {
      const body = new ReadableStream<Uint8Array>({
        start: controller => void feeds.push({ after: new URL(request.url).searchParams.get('after'), controller }),
      });
      return new HttpResponse(body, { headers: { 'content-type': 'text/event-stream' } });
    }),
    http.post<never, { id: string; text: string; channel?: string; re?: string }>(
      `${board}/messages`,
      async ({ request }) => {
        const post = await request.json();
        posts.push(post);
        await answered;
        if (failNextPost) {
          failNextPost = false;
          return HttpResponse.json({ error: 'unavailable' }, { status: 503 });
        }
        return HttpResponse.json(
          { message: message('200', { text: post.text, re: post.re ?? null }) },
          { status: 201 },
        );
      },
    ),
  );
  return {
    feeds,
    posts,
    failNextPost: () => (failNextPost = true),
    holdPosts: (until: Promise<void>) => (answered = until),
    send: (event: Partial<BoardEventView>) =>
      act(() =>
        feeds[0]!.controller.enqueue(
          encoder.encode(`id: ${event.cursor}\nevent: board\ndata: ${JSON.stringify(event)}\n\n`),
        ),
      ),
  };
};

describe('useBotChat', () => {
  it('keeps the newer version of each message, whichever order the snapshot and the feed bring them in', async () => {
    const { send, feeds } = serveBoard({
      pages: { '': { threads: [thread(message('52', { version: 60 }))], older: null } },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });
    await waitFor(() => expect(feeds).toHaveLength(1));
    expect(feeds[0]!.after).toBe('100');

    send({ cursor: '101', type: 'message.edited', message: message('52', { version: 61, text: 'edited' }) });
    await waitFor(() => expect(result.current.messages[0]!.text).toBe('edited'));
    send({
      cursor: '102',
      type: 'labels.changed',
      message: message('52', { version: 59, labels: { working: 'true' } }),
    });
    send({ cursor: '103', type: 'message.posted', message: message('99') });
    await waitFor(() => expect(result.current.messages.map(shown => shown.id)).toEqual(['52', '99']));
    expect(result.current.messages[0]).toMatchObject({ text: 'edited', version: 61 });
    expect(result.current.isRunning).toBe(false);

    send({
      cursor: '104',
      type: 'labels.changed',
      message: message('52', { version: 62, labels: { working: 'true' } }),
    });
    await waitFor(() => expect(result.current.isRunning).toBe(true));
  });

  it("counts a task's replies from the feed and is running and typing while its last reply carries the labels", async () => {
    const { send, feeds } = serveBoard({
      pages: {
        '': {
          threads: [
            thread(
              message('52', { task: { state: 'claimed' } as MessageView['task'] }),
              1,
              message('53', { re: '52' }),
            ),
          ],
          older: null,
        },
      },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });
    await waitFor(() => expect(feeds).toHaveLength(1));

    expect(result.current.typing).toBe(false);
    send({
      cursor: '101',
      type: 'message.posted',
      message: message('54', { re: '52', labels: { working: 'true', typing: 'true' } }),
    });

    await waitFor(() => expect(result.current.threads['52']).toMatchObject({ replies: 2, last: { id: '54' } }));
    expect(result.current.isRunning).toBe(true);
    expect(result.current.typing).toBe(true);
    expect(result.current.messages.map(shown => shown.id)).toEqual(['52']);
  });

  it('shows a post at once as pending, keeps a failed one, and sends it again under the same id', async () => {
    const { posts, failNextPost, holdPosts, feeds } = serveBoard({ pages: { '': { threads: [], older: null } } });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });
    await waitFor(() => expect(feeds).toHaveLength(1));

    failNextPost();
    act(() => result.current.sendMessage({ message: 'the login page redirects twice' }));
    await waitFor(() =>
      expect(result.current.pending).toMatchObject([{ text: 'the login page redirects twice', failed: true }]),
    );

    const { id } = result.current.pending[0]!;
    const answer = Promise.withResolvers<void>();
    holdPosts(answer.promise);
    act(() => result.current.sendMessage({ message: 'the login page redirects twice', id }));
    await waitFor(() => expect(result.current.pending).toMatchObject([{ id, failed: false }]));
    answer.resolve();
    await waitFor(() => expect(result.current.pending).toEqual([]));

    expect(posts).toEqual([
      { channel: 'general', text: 'the login page redirects twice', id },
      { channel: 'general', text: 'the login page redirects twice', id },
    ]);
    expect(result.current.messages.map(shown => shown.text)).toEqual(['the login page redirects twice']);
  });

  it('shows the channel in post order from the oldest page’s boundary, so Load earlier only adds above', async () => {
    serveBoard({
      pages: {
        '': {
          threads: [
            thread(message('60')),
            thread(message('65')),
            thread(message('40'), 1, message('70', { re: '40' })),
          ],
          older: '60.60',
        },
        '60.60': { threads: [thread(message('30')), thread(message('50'))], older: null },
      },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    expect(result.current.messages.map(shown => shown.id)).toEqual(['60', '65']);
    expect(result.current.threads['40']).toMatchObject({ replies: 1, last: { id: '70' } });

    await act(() => result.current.fetchNextPage());

    await waitFor(() => expect(result.current.messages.map(shown => shown.id)).toEqual(['30', '40', '50', '60', '65']));
    expect(result.current.hasNextPage).toBe(false);
  });

  it("shows a task with the bot's message that starts it, though the task was posted before the oldest page's boundary", async () => {
    serveBoard({
      pages: {
        '': {
          threads: [
            thread(message('60')),
            thread(message('65')),
            thread(
              message('59', { task: { state: 'claimed' } as MessageView['task'], labels: { message: '60' } }),
              1,
              message('70', { re: '59' }),
            ),
            thread(
              message('58', { task: { state: 'claimed' } as MessageView['task'] }),
              1,
              message('71', { re: '58' }),
            ),
          ],
          older: '60.60',
        },
      },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });

    await waitFor(() => expect(result.current.messages.map(shown => shown.id)).toEqual(['59', '60', '65']));
  });

  it('tells a loading, an empty and a failed channel apart', async () => {
    serveBoard({ pages: { '': { threads: [], older: null } } });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useBotChat({ botId: 'general' }), { wrapper });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.messages).toEqual([]);
    expect(result.current.error).toBeNull();

    server.use(http.get(`${board}/threads`, () => HttpResponse.json({ error: 'unauthorized' }, { status: 401 })));
    const failed = renderHook(() => useBotChat({ botId: 'other' }), { wrapper });
    await waitFor(() => expect(failed.result.current.error).not.toBeNull());
    expect(failed.result.current.isLoading).toBe(false);
  });

  it("opens one feed for the channel and a task's thread, and the thread runs on its own label", async () => {
    const { send, feeds, posts } = serveBoard({
      pages: { '': { threads: [], older: '40' } },
      threads: { '52': { message: message('52'), replies: [message('53', { re: '52' })] } },
    });
    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () => ({ channel: useBotChat({ botId: 'general' }), thread: useBotChat({ botId: 'general', taskId: '52' }) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.thread.messages.map(shown => shown.id)).toEqual(['53']));
    expect(result.current.thread.message?.id).toBe('52');
    expect(result.current.channel.threads['52']).toBeUndefined();

    send({
      cursor: '101',
      type: 'labels.changed',
      message: message('52', { version: 70, labels: { 'thread.working': 'true', 'thread.typing': 'true' } }),
    });
    await waitFor(() => expect(result.current.thread.isRunning).toBe(true));
    expect(result.current.thread.typing).toBe(true);
    expect(result.current.channel.isRunning).toBe(false);
    expect(result.current.channel.typing).toBe(false);
    expect(feeds).toHaveLength(1);

    act(() => result.current.thread.sendMessage({ message: 'is it on staging?' }));
    await waitFor(() => expect(posts).toMatchObject([{ re: '52', text: 'is it on staging?' }]));
  });
});

describe('useBotTasks', () => {
  it("marks a task done with the note on the task's message the channel shows, and refetches the tasks", async () => {
    const awaiting = message('52', {
      task: {
        state: 'blocked',
        blocked: { kind: 'awaiting_approval', reason: 'Fixed in auth/callback.ts.' },
      } as MessageView['task'],
    });
    const completed: unknown[] = [];
    let listed = 0;
    server.use(
      http.get(`${board}/tasks`, () => {
        listed++;
        return HttpResponse.json({ tasks: [thread(message('52'))], cursor: '100' });
      }),
      http.get(`${board}/messages/52`, () => HttpResponse.json({ message: awaiting, replies: [], cursor: '100' })),
      http.get(
        `${board}/events`,
        () => new HttpResponse(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } }),
      ),
      http.post(`${board}/tasks/52/unblock`, () => HttpResponse.json({ task: awaiting })),
      http.post(`${board}/tasks/52/claim`, () => HttpResponse.json({ claim: { epoch: 2, token: 'tok', until: '' } })),
      http.post(`${board}/tasks/52/complete`, async ({ request }) => {
        completed.push(await request.json());
        return HttpResponse.json({ task: awaiting });
      }),
    );
    const { wrapper } = makeWrapper();
    const { result } = renderHook(
      () => ({ tasks: useBotTasks({ botId: 'general' }), thread: useBotChat({ botId: 'general', taskId: '52' }) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.thread.message?.task).toBeDefined());
    await waitFor(() => expect(result.current.tasks.data).toHaveLength(1));

    await act(() => result.current.tasks.completeTask('52'));

    await waitFor(() => expect(listed).toBe(2));
    expect(completed).toEqual([{ epoch: 2, token: 'tok', result: 'Fixed in auth/callback.ts.' }]);
  });
});
