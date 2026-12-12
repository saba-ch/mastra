import { v4 as uuid } from '@lukeed/uuid';
import type { Me, MessageView, ThreadSummaryView } from '@mastra/core/bot';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useMastraClient } from '../mastra-client-context';

type Pending = { id: string; text: string; taskId?: string; failed: boolean };

/** What a page holds of one bot's channel, in the query cache under `['bot', botId]`. */
type Board = {
  messages: Record<string, MessageView>;
  threads: Record<string, ThreadSummaryView>;
  pending: Pending[];
};

const empty: Board = { messages: {}, threads: {}, pending: [] };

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
  messages: MessageView[];
  pending: Pending[];
  threads: Record<string, ThreadSummaryView>;
  me: Me | undefined;
  sendMessage: (args: { message: string; id?: string }) => void;
  isRunning: boolean;
  cancelRun: () => Promise<{ aborted: boolean }>;
  completeTask: () => Promise<{ task: MessageView }>;
  hasNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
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
  const { data: board } = useQuery({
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
    initialData: empty,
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

  const task = taskId ? board.messages[taskId]?.task : undefined;

  return {
    /** The channel's top-level messages, or the task's replies, oldest first. */
    messages: taskId
      ? (replies[taskId] ?? [])
      : Object.values(threads)
          .map(listed => listed.message)
          .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    /** Posts on their way, after the messages; a failed one stays until it is sent again with its `id`. */
    pending: board.pending.filter(held => held.taskId === taskId),
    /** Each top-level message by its id, with its reply count and last reply. */
    threads,
    me,
    /** Posts `message`, shown at once as pending. Pass a failed post's `id` to send it again. */
    sendMessage: ({ message, id = uuid() }: { message: string; id?: string }) =>
      post({ id, text: message, taskId, failed: false }),
    isRunning: taskId
      ? !!board.messages[taskId]?.labels['thread.working']
      : Object.values(threads).some(listed => listed.message.labels.working || listed.last?.labels.working),
    cancelRun: () => bot.abortThread({ taskId }),
    /** Marks the task done, with the note its thread's agent proposed it with as the result. */
    completeTask: () =>
      bot.completeTask({
        taskId: taskId!,
        result: task?.blocked?.kind === 'awaiting_approval' ? task.blocked.reason : undefined,
      }),
    hasNextPage: posts.hasNextPage,
    fetchNextPage: () => posts.fetchNextPage(),
  };
};
