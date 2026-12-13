import { v4 as uuid } from '@lukeed/uuid';
import type { MastraClient } from '@mastra/client-js';
import type { Me, MessageView, ThreadSummaryView, ThreadsPage } from '@mastra/core/bot';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData, QueryClient, UseInfiniteQueryResult } from '@tanstack/react-query';

import { useMastraClient } from '../mastra-client-context';

export type Pending = { id: string; text: string; taskId?: string; failed: boolean };

/** What a page holds of one bot's channel, in the query cache under `['bot', botId]`. */
type Board = {
  messages: Record<string, MessageView>;
  threads: Record<string, ThreadSummaryView>;
  pending: Pending[];
};

const addMessages = (board: Board, views: MessageView[]): Board => {
  const messages = { ...board.messages };
  for (const view of views) {
    const held = messages[view.id];
    if (!held || view.version >= held.version) messages[view.id] = view;
  }
  return { ...board, messages };
};

const addThreads = (board: Board, listed: ThreadSummaryView[]): Board => {
  const threads = { ...board.threads };
  for (const thread of listed) threads[thread.message.id] = thread;
  return addMessages(
    { ...board, threads },
    listed.flatMap(thread => (thread.last ? [thread.message, thread.last] : [thread.message])),
  );
};

const addPost = (board: Board, message: MessageView): Board =>
  message.re || board.threads[message.id]
    ? addMessages(board, [message])
    : addThreads(board, [{ message, replies: 0, last: null }]);

/** Marks a task done as the caller, with the note its thread's agent proposed it with, read from the bot's shared messages. */
export const completeTask = (queryClient: QueryClient, client: MastraClient, botId: string, taskId: string) => {
  const task = queryClient.getQueryData<Board>(['bot', botId])?.messages[taskId]?.task;
  return client.getBot(botId).completeTask({
    taskId,
    result: task?.blocked?.kind === 'awaiting_approval' ? task.blocked.reason : undefined,
  });
};

/**
 * A bot's channel, or with `taskId` that task's thread, kept current by the bot's feed: a snapshot, then the
 * events after its cursor, each message's newer `version` winning. Every hook for one bot shares the messages
 * and one feed, held in the TanStack Query cache.
 */
export const useBotChat = ({
  botId,
  taskId,
}: {
  botId: string;
  taskId?: string;
}): {
  /**
   * The channel's top-level messages, or the task's replies, oldest first. A task the bot made carries its title in
   * the label `title` and, in `message`, the id of the bot's message that starts it, and is shown with that message.
   */
  messages: MessageView[];
  /** The task's own message, with its `task`, as the board's `ThreadView` has it. Undefined for the channel. */
  message: MessageView | undefined;
  /** Posts on their way, shown after `messages`. A failed one stays until it is sent again with its `id`. */
  pending: Pending[];
  /** Each top-level message by its id, with its reply count and last reply. */
  threads: Record<string, ThreadSummaryView>;
  me: Me | undefined;
  /** Posts `message`, shown at once in `pending`. Pass a failed post's `id` to send it again; it still posts once. */
  sendMessage: (args: { message: string; id?: string }) => void;
  isRunning: boolean;
  /** Whether the bot is writing: a top-level message or a thread's last reply carries `typing`, or the task's message `thread.typing`. */
  typing: boolean;
  cancelRun: () => Promise<{ aborted: boolean }>;
  /** Marks the task done, with the note its thread's agent proposed it with as the result. */
  completeTask: () => Promise<{ task: MessageView }>;
  /** While the first snapshot (the channel's latest page, or the thread) loads. */
  isLoading: boolean;
  /** Why the snapshot or the feed failed. */
  error: Error | null;
  hasNextPage: boolean;
  fetchNextPage: UseInfiniteQueryResult<InfiniteData<ThreadsPage>, Error>['fetchNextPage'];
  isFetchingNextPage: boolean;
} => {
  const client = useMastraClient();
  const queryClient = useQueryClient();
  const bot = client.getBot(botId);
  const key = ['bot', botId];

  const posts = useInfiniteQuery({
    queryKey: ['bot', botId, 'posts'],
    queryFn: async ({ pageParam }) => {
      const page = await bot.listPosts({ before: pageParam });
      queryClient.setQueryData<Board>(key, board => addThreads(board!, page.threads));
      return page;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.older ?? undefined,
    enabled: !taskId,
  });

  const thread = useQuery({
    queryKey: ['bot', botId, 'thread', taskId],
    queryFn: async () => {
      const thread = await bot.getThread(taskId!);
      queryClient.setQueryData<Board>(key, board => addMessages(board!, [thread.message, ...thread.replies]));
      return thread;
    },
    enabled: !!taskId,
  });

  const cursor = taskId ? thread.data?.cursor : posts.data?.pages[0]?.cursor;
  const feed = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      for await (const event of bot.events({ after: cursor, signal })) {
        const { message } = event;
        if (!message) continue;
        queryClient.setQueryData<Board>(key, board =>
          event.type === 'message.posted' ? addPost(board!, message) : addMessages(board!, [message]),
        );
        void queryClient.invalidateQueries({ queryKey: ['bot', botId, 'tasks'] });
      }
      return queryClient.getQueryData<Board>(key)!;
    },
    initialData: { messages: {}, threads: {}, pending: [] },
    enabled: cursor !== undefined,
  });

  const { data: me } = useQuery({
    queryKey: ['board', 'me'],
    queryFn: () => bot.getMe(),
    staleTime: Infinity,
  });

  const { mutate: post } = useMutation({
    mutationFn: (pending: Pending) => bot.createPost({ id: pending.id, text: pending.text, taskId: pending.taskId }),
    onMutate: pending =>
      queryClient.setQueryData<Board>(key, board => ({
        ...board!,
        pending: [...board!.pending.filter(held => held.id !== pending.id), pending],
      })),
    onSuccess: ({ message }, pending) =>
      queryClient.setQueryData<Board>(key, board =>
        addPost({ ...board!, pending: board!.pending.filter(held => held.id !== pending.id) }, message),
      ),
    onError: (_error, pending) =>
      queryClient.setQueryData<Board>(key, board => ({
        ...board!,
        pending: board!.pending.map(held => (held.id === pending.id ? { ...held, failed: true } : held)),
      })),
  });

  const board = feed.data;
  const snapshot = taskId ? thread : posts;
  const pages = posts.data?.pages ?? [];
  const boundary = pages.at(-1)?.older
    ? pages
        .flatMap(page => page.threads)
        .map(listed => (listed.last ?? listed.message).createdAt)
        .toSorted()[0]
    : undefined;

  const replies: Record<string, MessageView[]> = {};
  for (const message of Object.values(board.messages).toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)))
    if (message.re) (replies[message.re] ??= []).push(message);

  const threads: Record<string, ThreadSummaryView> = {};
  for (const listed of Object.values(board.threads)) {
    const own = replies[listed.message.id] ?? [];
    threads[listed.message.id] = {
      message: board.messages[listed.message.id]!,
      replies: listed.replies + own.filter(reply => !listed.last || reply.createdAt > listed.last.createdAt).length,
      last: own.at(-1) ?? null,
    };
  }

  return {
    messages: taskId
      ? (replies[taskId] ?? [])
      : Object.values(threads)
          .map(listed => listed.message)
          .filter(
            root =>
              !boundary || (board.messages[root.labels.message ?? root.id]?.createdAt ?? root.createdAt) >= boundary,
          )
          .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    message: taskId ? board.messages[taskId] : undefined,
    pending: board.pending.filter(held => held.taskId === taskId),
    threads,
    me,
    sendMessage: ({ message, id = uuid() }: { message: string; id?: string }) =>
      post({ id, text: message, taskId, failed: false }),
    isRunning: taskId
      ? !!board.messages[taskId]?.labels['thread.working']
      : Object.values(threads).some(listed => listed.message.labels.working || listed.last?.labels.working),
    typing: taskId
      ? !!board.messages[taskId]?.labels['thread.typing']
      : Object.values(threads).some(listed => listed.message.labels.typing || listed.last?.labels.typing),
    cancelRun: () => bot.abortThread({ taskId }),
    completeTask: () => completeTask(queryClient, client, botId, taskId!),
    isLoading: snapshot.isLoading,
    error: snapshot.error ?? feed.error,
    hasNextPage: posts.hasNextPage,
    fetchNextPage: posts.fetchNextPage,
    isFetchingNextPage: posts.isFetchingNextPage,
  };
};
