import type { Me, MessageView } from '@mastra/client-js';
import type { Pending } from '@mastra/react';
import { useState } from 'react';
import { MessageList } from './message-list';
import { TaskState } from './task-state';
import { AgentIndicator } from '@/ds/components/AgentIndicator';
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
  /** The task's session is working: its indicator and Stop show. */
  isRunning: boolean;
  cancelRun: () => Promise<unknown>;
  /** Marks the task done, shown while it waits for a person to. */
  completeTask: () => Promise<unknown>;
  onClose: () => void;
  /** Where the task session's traces are. */
  tracesHref?: string;
}

/** A task's thread: the task with its state and Mark done, its replies, and a composer to reply in it. */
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
  const [stopping, setStopping] = useState(false);
  const [completing, setCompleting] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex items-start gap-2">
          <Txt as="h2" variant="card-title" lines={3} className="min-w-0 flex-1">
            {task.text}
          </Txt>
          <Button variant="ghost" size="icon-sm" aria-label="Close thread" onClick={onClose}>
            <IconCrossMedium />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {task.task && <TaskState task={task.task} />}
          {isRunning && (
            <>
              <AgentIndicator state="thinking" />
              <Button
                variant="ghost"
                size="sm"
                loading={stopping}
                onClick={() => {
                  setStopping(true);
                  void cancelRun().finally(() => setStopping(false));
                }}
              >
                Stop
              </Button>
            </>
          )}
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
                  void completeTask().finally(() => setCompleting(false));
                }}
              >
                Mark done
              </Button>
            )}
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <MessageList
          messages={messages}
          pending={pending}
          threads={{}}
          me={me}
          typing={typing}
          sendMessage={sendMessage}
          placeholder="Reply"
        />
      </div>
    </div>
  );
}
