import { v4 as uuid } from '@lukeed/uuid';
import type { MessageView, ThreadSummaryView } from '@mastra/core/bot';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutateFunction, UseQueryResult } from '@tanstack/react-query';

import { useMastraClient } from '../../mastra-client-context';

/** A bot's tasks, whatever their state, oldest first. `useBotChat`'s feed keeps them current. */
export const useBotTasks = ({
  botId,
}: {
  botId: string;
}): UseQueryResult<ThreadSummaryView[], Error> & {
  createTask: UseMutateFunction<{ task: MessageView }, Error, { text: string }>;
  completeTask: UseMutateFunction<{ task: MessageView }, Error, string>;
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

  const { mutate: completeTask } = useMutation({
    mutationFn: (taskId: string) => {
      const task = tasks.data?.find(listed => listed.message.id === taskId)?.message.task;
      return bot.completeTask({
        taskId,
        result: task?.blocked?.kind === 'awaiting_approval' ? task.blocked.reason : undefined,
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  return { ...tasks, createTask, completeTask };
};
