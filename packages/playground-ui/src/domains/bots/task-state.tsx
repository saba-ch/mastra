import type { MessageView } from '@mastra/client-js';
import { Badge } from '@/ds/components/Badge';

type Task = NonNullable<MessageView['task']>;

const stateWords: Partial<Record<Task['state'], string>> = {
  ready: 'To do',
  claimed: 'Working',
  blocked: 'Waiting for a reply',
  completed: 'Done',
  canceled: 'Canceled',
};

/** A task's state in the words a person reads: To do, Working, Waiting for a reply, Ready to mark done, Done. */
export function TaskState({ task }: { task: Task }) {
  if (task.blocked?.kind === 'awaiting_approval') {
    return (
      <Badge variant="success" indicator="dot" size="sm">
        Ready to mark done
      </Badge>
    );
  }
  if (task.state === 'claimed') {
    return (
      <Badge variant="info" indicator="pulse" size="sm">
        Working
      </Badge>
    );
  }
  return (
    <Badge variant={task.state === 'blocked' ? 'warning' : 'neutral'} size="sm">
      {stateWords[task.state] ?? task.state}
    </Badge>
  );
}
