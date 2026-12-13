import type { MessageView } from '@mastra/client-js';
import { useState } from 'react';
import { TaskState } from './task-state';
import { Button } from '@/ds/components/Button';
import { Txt } from '@/ds/components/Txt';
import { IconChatBubbles } from '@/ds/icons/central/IconChatBubbles';
import { useLinkComponent } from '@/lib/framework';

export interface ThreadItemProps {
  message: MessageView;
  task: NonNullable<MessageView['task']>;
  /** Where the task's thread opens. */
  href?: string;
  /** Marks the task done, shown while it waits for a person to. */
  onMarkDone?: () => Promise<unknown>;
}

/** A task in the channel, on one line: its title, its state, and Mark done while it waits for a person to. */
export function ThreadItem({ message, task, href, onMarkDone }: ThreadItemProps) {
  const { Link } = useLinkComponent();
  const [completing, setCompleting] = useState(false);
  const title = message.labels.title ?? message.text;

  return (
    <div className="flex max-w-full min-w-0 items-center gap-2">
      <Link href={href} aria-label={`Open the thread of ${title}`} className="flex min-w-0 items-center gap-1.5">
        <IconChatBubbles aria-hidden tone="muted" className="size-icon-xs shrink-0" />
        <Txt as="span" variant="label" truncate>
          {title}
        </Txt>
        <span className="shrink-0">
          <TaskState task={task} />
        </span>
      </Link>
      {task.blocked?.kind === 'awaiting_approval' && onMarkDone && (
        <Button
          size="sm"
          variant="primary"
          className="shrink-0"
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
  );
}
