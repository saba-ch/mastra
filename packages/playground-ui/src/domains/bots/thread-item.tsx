import type { MessageView } from '@mastra/client-js';
import { TaskState } from './task-state';
import { Button } from '@/ds/components/Button';
import { Card, CardContent, CardFooter } from '@/ds/components/Card';
import { PendingIndicator } from '@/ds/components/PendingIndicator';
import { Txt } from '@/ds/components/Txt';
import { focusRingInset } from '@/ds/primitives/transitions';
import { cn } from '@/lib/utils';

export interface ThreadItemProps {
  message: MessageView;
  task: NonNullable<MessageView['task']>;
  replies: number;
  /** Opens the task's thread. */
  onClick: () => void;
  /** Marks the task done, shown while it waits for a person to. */
  onMarkDone?: () => void;
}

/** A task in the channel: its text, its state, its replies, the note it was proposed done with or its result. */
export function ThreadItem({ message, task, replies, onClick, onMarkDone }: ThreadItemProps) {
  const note = task.blocked?.kind === 'awaiting_approval' ? task.blocked.reason : task.result;

  return (
    <Card as="div" interactive className="relative w-full max-w-120">
      <button
        type="button"
        onClick={onClick}
        className={cn('absolute inset-0 rounded-xl', focusRingInset)}
        aria-label={`Open the thread of ${message.text}`}
      />
      <CardContent className="pointer-events-none relative">
        <div className="flex flex-col gap-2">
          <Txt variant="body-sm" lines={4}>
            {message.text}
          </Txt>
          <div className="flex flex-wrap items-center gap-2">
            <TaskState task={task} />
            <Txt as="span" variant="caption" tone="muted" numeric>
              {replies} {replies === 1 ? 'reply' : 'replies'}
            </Txt>
            {message.labels['thread.typing'] && <PendingIndicator />}
          </div>
          {note && (
            <Txt variant="caption" tone="muted" lines={3}>
              {note}
            </Txt>
          )}
        </div>
      </CardContent>
      {task.blocked?.kind === 'awaiting_approval' && onMarkDone && (
        <CardFooter className="relative">
          <Button size="sm" variant="primary" className="ml-auto" onClick={onMarkDone}>
            Mark done
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
