import type { MessageView } from '@mastra/client-js';
import { useState } from 'react';
import { TaskState } from './task-state';
import { Button } from '@/ds/components/Button';
import { CardContent, CardLink } from '@/ds/components/Card';
import { Txt } from '@/ds/components/Txt';
import { useLinkComponent } from '@/lib/framework';

export interface ThreadItemProps {
  message: MessageView;
  task: NonNullable<MessageView['task']>;
  replies: number;
  /** Where the task's thread opens. */
  href?: string;
  /** Marks the task done, shown while it waits for a person to. */
  onMarkDone?: () => Promise<unknown>;
}

/** A task in the channel: its text, its state, its replies, the note it was proposed done with or its result. */
export function ThreadItem({ message, task, replies, href, onMarkDone }: ThreadItemProps) {
  const { Link } = useLinkComponent();
  const [completing, setCompleting] = useState(false);
  const note = task.blocked?.kind === 'awaiting_approval' ? task.blocked.reason : task.result;

  return (
    <div className="group/card relative w-full max-w-120">
      {href && (
        <CardLink stretched href={href} LinkComponent={Link} aria-label={`Open the thread of ${message.text}`} />
      )}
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
          </div>
          {note && (
            <Txt variant="caption" tone="muted" lines={3}>
              {note}
            </Txt>
          )}
          {task.blocked?.kind === 'awaiting_approval' && onMarkDone && (
            <Button
              size="sm"
              variant="primary"
              className="pointer-events-auto self-end"
              loading={completing}
              onClick={() => {
                setCompleting(true);
                void onMarkDone()
                  .catch(() => {})
                  .finally(() => setCompleting(false));
              }}
            >
              Mark done
            </Button>
          )}
        </div>
      </CardContent>
    </div>
  );
}
