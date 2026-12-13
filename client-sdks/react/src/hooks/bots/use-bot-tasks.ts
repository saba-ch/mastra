import { v4 as uuid } from '@lukeed/uuid';
import type { MessageView, ThreadSummaryView } from '@mastra/core/bot';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutateAsyncFunction, UseMutateFunction, UseQueryResult } from '@tanstack/react-query';

import { completeTask } from '../../agent/use-bot-chat';
import { useMastraClient } from '../../mastra-client-context';

/** A bot's tasks, whatever their state, oldest first. `useBotChat`'s feed keeps them current. */
export const useBotTasks = ({
  botId,
}: {
  botId: string;
}): UseQueryResult<ThreadSummaryView[], Error> & {
  createTask: UseMutateFunction<{ task: MessageView }, Error, { text: string }>;
  /** Resolves once the task is done, so a button can show it is busy until then. */
  completeTask: UseMutateAsyncFunction<{ task: MessageView }, Error, string>;
} => {
  const client = useMastraClient();
  const queryClient = useQueryClient();
  const bot = client.getBot(botId);
  const queryKey = ['bot', botId, 'tasks'];

  const tasks = useQuery({ queryKey, queryFn: () => bot.listTasks(), select: page => page.tasks });

  const { mutate: createTask } = useMutation({
    mutationFn: ({ text }: { text: string }) => bot.createTask({ id: uuid(), text }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  const completion = useMutation({
    mutationFn: (taskId: string) => completeTask(queryClient, client, botId, taskId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  return { ...tasks, createTask, completeTask: completion.mutateAsync };
};
