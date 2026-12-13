import type { ThreadsPage } from '@mastra/client-js';
import { TooltipProvider } from '@mastra/playground-ui/components/Tooltip';
import { LinkComponentProvider } from '@mastra/playground-ui/lib/framework';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import Bot from '../bot';
import {
  awaitingTask,
  bots,
  byAda,
  byBen,
  me,
  message,
  page,
  summary,
  tasks,
  tasksInEveryState,
  thread,
} from './fixtures/bots';
import { Link } from '@/lib/link';
import { stubLinkPaths } from '@/test/link-provider';
import { server } from '@/test/msw-server';
import { renderWithProviders, TEST_BASE_URL } from '@/test/render';

const board = `${TEST_BASE_URL}/api/board`;

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

const serveBoard = (threads: ThreadsPage) =>
  server.use(
    http.get(`${TEST_BASE_URL}/api/bots`, () => HttpResponse.json(bots)),
    http.get(`${board}/me`, () => HttpResponse.json(me)),
    http.get(`${board}/threads`, () => HttpResponse.json(threads)),
    http.get(`${board}/messages/52`, () => HttpResponse.json(thread)),
    http.get(`${board}/tasks`, () => HttpResponse.json(tasks)),
    http.get(
      `${board}/events`,
      () => new HttpResponse(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } }),
    ),
  );

const renderPage = (entry = '/bots/general') =>
  renderWithProviders(
    <TooltipProvider>
      <LinkComponentProvider Link={Link} navigate={() => {}} paths={stubLinkPaths}>
        <Routes>
          <Route path="/bots/:botId" element={<Bot />}>
            <Route path="tasks" element={null} />
            <Route path="tasks/:taskId" element={null} />
          </Route>
        </Routes>
        <LocationProbe />
      </LinkComponentProvider>
    </TooltipProvider>,
    { router: { initialEntries: [entry] } },
  );

const line = async (title: string) =>
  (await screen.findByRole('link', { name: `Open the thread of ${title}` })).parentElement ?? document.body;

const bubble = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-slot="message"]');

describe('Bot page', () => {
  describe('when the bot has a name', () => {
    it('shows the name in the breadcrumb and the composer', async () => {
      serveBoard(page([]));
      renderPage();

      expect(await screen.findByRole('textbox', { name: 'Message General' })).not.toBeNull();
      expect(screen.getByRole('link', { name: 'Bots' }).closest('nav')?.textContent).toContain('General');
    });
  });

  describe('when the channel has a post by the viewer and an answer by the bot', () => {
    it("puts the viewer's own post on the right and the bot's answer on the left, neither with a name", async () => {
      serveBoard(
        page([
          summary(message('40', { ...byAda, text: 'what is 6 times 7?' })),
          summary(message('41', { text: '6 × 7 = 42.' })),
        ]),
      );
      renderPage();

      const own = (await screen.findByText('what is 6 times 7?')).closest<HTMLElement>('[data-slot="message"]');
      const answer = screen.getByText('6 × 7 = 42.').closest<HTMLElement>('[data-slot="message"]');
      expect(own?.getAttribute('data-from')).toBe('user');
      expect(answer?.getAttribute('data-from')).toBe('assistant');
      expect(within(answer ?? document.body).queryByText('general')).toBeNull();
      expect(screen.queryByText('ada')).toBeNull();
    });
  });

  describe('when another person posted in the channel', () => {
    it("shows that person's name above their message", async () => {
      serveBoard(page([summary(message('42', { ...byBen, text: 'the deploy is green' }))]));
      renderPage();

      const theirs = (await screen.findByText('the deploy is green')).closest<HTMLElement>('[data-slot="message"]');
      expect(theirs?.previousElementSibling?.textContent).toBe('ben');
    });
  });

  describe('when a message mentions someone', () => {
    it('shows a mention of an author on the page by their handle, and leaves any other as written', async () => {
      serveBoard(
        page([
          summary(message('40', { ...byAda, text: 'what is 6 times 7?' })),
          summary(message('41', { text: '@[mastra:user:user] it is 42; @[slack:T1:U2] agrees.' })),
        ]),
      );
      renderPage();

      expect(await screen.findByText('@ada it is 42; @[slack:T1:U2] agrees.')).not.toBeNull();
    });
  });

  describe('when the channel has a task in every state', () => {
    it('shows each task on a line with its title and the words a person reads for its state', async () => {
      serveBoard(tasksInEveryState);
      renderPage();

      expect(within(await line('Rotate the staging keys')).getByText('To do')).not.toBeNull();
      expect(within(await line('Update the changelog')).getByText('Working')).not.toBeNull();
      expect(within(await line('Fix the login redirect')).getByText('Ready to mark done')).not.toBeNull();
      expect(within(await line('Check the backup job')).getByText('Waiting for a reply')).not.toBeNull();
      expect(within(await line('Ship the release')).getByText('Done')).not.toBeNull();
    });

    it("puts each line above the bot's message that is the task, and leaves the asking message and later messages plain", async () => {
      serveBoard(tasksInEveryState);
      renderPage();

      const fix = await line('Fix the login redirect');
      expect(fix.parentElement?.nextElementSibling).toBe(bubble('On it. I started a thread for this.'));
      expect(within(bubble('the login page redirects twice, can you fix it?')!).queryByRole('link')).toBeNull();
      expect(
        bubble('Done. The callback ran twice; the fix is in auth/callback.ts.')?.previousElementSibling,
      ).toBeNull();
      expect(screen.getAllByRole('link', { name: /^Open the thread of / })).toHaveLength(6);
    });

    it('shows Mark done only on the line of the task waiting to be marked done, and no note or reply count', async () => {
      serveBoard(tasksInEveryState);
      renderPage();

      expect(within(await line('Fix the login redirect')).getByRole('button', { name: 'Mark done' })).not.toBeNull();
      expect(screen.getAllByRole('button', { name: 'Mark done' })).toHaveLength(1);
      expect(screen.queryByText('The callback ran twice; fixed in auth/callback.ts.')).toBeNull();
      expect(screen.queryByText('3 replies')).toBeNull();
    });
  });

  describe('when a person added a task from the Tasks panel', () => {
    it('shows it in the channel on a line of its own, titled with its text, where it was added', async () => {
      serveBoard(tasksInEveryState);
      renderPage();

      const added = await line('rename the bucket');
      expect(within(added).getByText('To do')).not.toBeNull();
      expect(added.closest('[data-slot="message"]')).toBeNull();
      expect(added.parentElement?.querySelector('[data-slot="message"]')).toBeNull();
    });
  });

  describe('when Mark done is pressed twice on a line before the first settles', () => {
    it('completes the task once', async () => {
      serveBoard(tasksInEveryState);
      const completed = vi.fn<() => void>();
      const { promise: settle, resolve } = Promise.withResolvers<void>();
      server.use(
        http.post(`${board}/tasks/52/unblock`, () => HttpResponse.json({ task: awaitingTask })),
        http.post(`${board}/tasks/52/claim`, () =>
          HttpResponse.json({ claim: { epoch: 2, token: 'tok', until: '2026-12-12T13:00:00.000Z' } }),
        ),
        http.post(`${board}/tasks/52/complete`, async () => {
          completed();
          await settle;
          return HttpResponse.json({ task: awaitingTask });
        }),
      );
      renderPage();

      const markDone = within(await line('Fix the login redirect')).getByRole('button', { name: 'Mark done' });
      fireEvent.click(markDone);
      await waitFor(() => expect(completed).toHaveBeenCalled());
      fireEvent.click(markDone);
      resolve();

      await waitFor(() => expect(markDone.getAttribute('aria-busy')).toBeNull());
      expect(completed).toHaveBeenCalledTimes(1);
    });
  });

  describe('when Mark done on a line fails', () => {
    it('leaves Mark done ready to press again', async () => {
      serveBoard(tasksInEveryState);
      server.use(
        http.post(`${board}/tasks/52/unblock`, () => HttpResponse.json({ error: 'unavailable' }, { status: 503 })),
      );
      renderPage();

      const markDone = within(await line('Fix the login redirect')).getByRole('button', { name: 'Mark done' });
      fireEvent.click(markDone);
      await waitFor(() => expect(markDone.getAttribute('aria-busy')).toBe('true'));

      await waitFor(() => expect(markDone.getAttribute('aria-busy')).toBeNull());
    });
  });

  describe('when Mark done is pressed on a line', () => {
    it('completes the task with the note it was proposed with', async () => {
      serveBoard(tasksInEveryState);
      const completed = vi.fn<(body: unknown) => void>();
      server.use(
        http.post(`${board}/tasks/52/unblock`, () => HttpResponse.json({ task: awaitingTask })),
        http.post(`${board}/tasks/52/claim`, () =>
          HttpResponse.json({ claim: { epoch: 2, token: 'tok', until: '2026-12-12T13:00:00.000Z' } }),
        ),
        http.post(`${board}/tasks/52/complete`, async ({ request }) => {
          completed(await request.json());
          return HttpResponse.json({ task: awaitingTask });
        }),
      );
      renderPage();

      fireEvent.click(within(await line('Fix the login redirect')).getByRole('button', { name: 'Mark done' }));

      await waitFor(() =>
        expect(completed).toHaveBeenCalledWith({
          epoch: 2,
          token: 'tok',
          result: 'The callback ran twice; fixed in auth/callback.ts.',
        }),
      );
    });
  });

  describe('when a line is clicked', () => {
    it("opens the task's thread at its address", async () => {
      serveBoard(tasksInEveryState);
      renderPage();

      fireEvent.click(await screen.findByRole('link', { name: 'Open the thread of Fix the login redirect' }));

      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/bots/general/tasks/52'));
    });
  });

  describe('when a post fails', () => {
    it('keeps it with Retry, which sends it again under the same id', async () => {
      serveBoard(page([]));
      const posts = vi.fn<(body: unknown) => void>();
      server.use(
        http.post(`${board}/messages`, async ({ request }) => {
          const body = await request.json();
          posts(body);
          if (posts.mock.calls.length === 1) return HttpResponse.json({ error: 'unavailable' }, { status: 503 });
          return HttpResponse.json({ message: message('70', { ...byAda, text: 'hello' }) }, { status: 201 });
        }),
      );
      renderPage();

      const composer = await screen.findByRole('textbox', { name: 'Message General' });
      fireEvent.change(composer, { target: { value: 'hello' } });
      fireEvent.keyDown(composer, { key: 'Enter' });
      expect(await screen.findByText('hello')).not.toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

      await waitFor(() => expect(screen.queryByText('Failed to send')).toBeNull());
      expect(posts).toHaveBeenCalledTimes(2);
      expect(posts.mock.calls[1]).toEqual(posts.mock.calls[0]);
    });
  });

  describe('when the main session is running', () => {
    it('turns send into Stop, which stops the main session', async () => {
      serveBoard(page([summary(message('40', { ...byAda, text: 'hi', labels: { working: 'true', typing: 'true' } }))]));
      const aborted = vi.fn<(body: unknown) => void>();
      server.use(
        http.post(`${TEST_BASE_URL}/api/bots/general/abort`, async ({ request }) => {
          aborted(await request.json());
          return HttpResponse.json({ aborted: true });
        }),
      );
      renderPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));

      await waitFor(() => expect(aborted).toHaveBeenCalledWith({}));
      expect(screen.getByTestId('pending-indicator')).not.toBeNull();
    });
  });

  describe('when nothing is running', () => {
    it('shows no Stop', async () => {
      serveBoard(page([summary(message('40', { text: 'hi' }))]));
      renderPage();

      await screen.findByText('hi');
      expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    });
  });

  describe('when the channel is empty', () => {
    it("greets with the bot's name over the composer", async () => {
      serveBoard(page([]));
      renderPage();

      expect(await screen.findByRole('heading', { name: 'What can General do for you today?' })).not.toBeNull();
    });
  });

  describe('when the address is a task thread', () => {
    it('opens the thread with the title, the note, its replies, Mark done and a reply composer', async () => {
      serveBoard(tasksInEveryState);
      renderPage('/bots/general/tasks/52');

      const panel =
        (await screen.findByRole('heading', { name: 'Fix the login redirect' })).parentElement?.parentElement ??
        document.body;
      expect(within(panel).getByText('The callback ran twice; fixed in auth/callback.ts.')).not.toBeNull();
      expect(within(panel).getByText('Ready to mark done')).not.toBeNull();
      expect(within(panel).getByRole('button', { name: 'Mark done' })).not.toBeNull();
      expect(await screen.findByText('Found it: the callback runs twice.')).not.toBeNull();
      expect(screen.getByRole('textbox', { name: 'Reply' })).not.toBeNull();
    });
  });

  describe('when the address is the Tasks list', () => {
    it('lists the newest task first', async () => {
      serveBoard(tasksInEveryState);
      renderPage('/bots/general/tasks');

      const rows = within(await screen.findByRole('navigation', { name: 'Tasks' })).getAllByRole('button');
      expect(rows.map(row => row.textContent?.split(' ')[0])).toEqual([
        'rename',
        'Ship',
        'Check',
        'Fix',
        'Update',
        'Rotate',
      ]);
    });

    it('adds a task a person wrote', async () => {
      serveBoard(tasksInEveryState);
      const created = vi.fn<(body: unknown) => void>();
      server.use(
        http.post(`${board}/tasks`, async ({ request }) => {
          created(await request.json());
          return HttpResponse.json({ task: message('80', { ...byAda, text: 'rename the bucket' }) }, { status: 201 });
        }),
      );
      renderPage('/bots/general/tasks');

      const field = await screen.findByRole('textbox', { name: 'Add a task' });
      fireEvent.change(field, { target: { value: 'rename the bucket' } });
      fireEvent.submit(field);

      await waitFor(() =>
        expect(created).toHaveBeenCalledWith(
          expect.objectContaining({ channel: 'general', text: 'rename the bucket' }),
        ),
      );
    });
  });
});
