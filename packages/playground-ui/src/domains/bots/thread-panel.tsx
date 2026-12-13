import type { Me, MessageView } from '@mastra/client-js';
import type { Pending } from '@mastra/react';
import { useState } from 'react';
import { MessageList } from './message-list';
import { TaskState } from './task-state';
import { Button } from '@/ds/components/Button';
import { Txt } from '@/ds/components/Txt';
import { IconCrossMedium } from '@/ds/icons/central/IconCrossMedium';
import { useLinkComponent } from '@/lib/framework';

export interface ThreadPanelProps {
  /** The task's own message, with its `task`. */
  task: MessageView;
  /** The thread's replies, oldest first. */
  messages: MessageView[];
  pending: Pending[];
  me: Me;
  typing: boolean;
  sendMessage: (args: { message: string; id?: string }) => void;
  /** The task's session is working: with nothing typed, the send button stops it. */
  isRunning: boolean;
  cancelRun: () => Promise<unknown>;
  /** Marks the task done, shown while it waits for a person to. */
  completeTask: () => Promise<unknown>;
  onClose: () => void;
  /** Where the task session's traces are. */
  tracesHref?: string;
}

/**
 * A task's thread: the task's title, what was asked, its state, the note it was proposed done with or its result, and
 * Mark done; then its replies, and a composer to reply in it.
 */
export function ThreadPanel({
  task,
  messages,
  pending,
  me,
  typing,
  sendMessage,
  isRunning,
  cancelRun,
  completeTask,
  onClose,
  tracesHref,
}: ThreadPanelProps) {
  const { Link } = useLinkComponent();
  const [completing, setCompleting] = useState(false);
  const note = task.task?.blocked?.kind === 'awaiting_approval' ? task.task.blocked.reason : task.task?.result;

  const header = (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <Txt as="h2" variant="card-title" lines={3} className="min-w-0 flex-1">
          {task.labels.title ?? task.text}
        </Txt>
        <Button variant="ghost" size="icon-sm" aria-label="Close thread" onClick={onClose}>
          <IconCrossMedium />
        </Button>
      </div>
      {task.labels.title && (
        <Txt variant="body-sm" tone="muted" lines={3}>
          {task.text}
        </Txt>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {task.task && <TaskState task={task.task} />}
        <div className="ml-auto flex items-center gap-2">
          {tracesHref && (
            <Button variant="ghost" size="sm" render={<Link href={tracesHref} />}>
              Traces
            </Button>
          )}
          {task.task?.blocked?.kind === 'awaiting_approval' && (
            <Button
              variant="primary"
              size="sm"
              loading={completing}
              onClick={() => {
                setCompleting(true);
                void completeTask()
                  .catch(() => {})
                  .finally(() => setCompleting(false));
              }}
            >
              Mark done
            </Button>
          )}
        </div>
      </div>
      {note && (
        <Txt variant="caption" tone="muted" lines={3}>
          {note}
        </Txt>
      )}
    </div>
  );

  return (
    <MessageList
      messages={messages}
      pending={pending}
      me={me}
      typing={typing}
      isRunning={isRunning}
      cancelRun={cancelRun}
      sendMessage={sendMessage}
      placeholder="Reply"
      header={header}
    />
  );
}
