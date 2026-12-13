import type { ThreadSummaryView } from '@mastra/client-js';
import { AddTask } from './add-task';
import { TaskState } from './task-state';
import { Button } from '@/ds/components/Button';
import { EmptyState } from '@/ds/components/EmptyState';
import { ThreadList, ThreadListItem, ThreadListItems } from '@/ds/components/ThreadList';
import { Txt } from '@/ds/components/Txt';
import { IconCrossMedium } from '@/ds/icons/central/IconCrossMedium';

export interface TasksPanelProps {
  /** The bot's tasks, whatever their state, oldest first as `useBotTasks` gives them; the list shows the newest first. */
  tasks: ThreadSummaryView[];
  onTaskClick: (taskId: string) => void;
  onAddTask: (text: string) => void;
  onClose: () => void;
}

/** All the bot's tasks with their state, newest first, each opening its thread, and Add task. */
export function TasksPanel({ tasks, onTaskClick, onAddTask, onClose }: TasksPanelProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
        <Txt as="h2" variant="card-title" className="flex-1">
          Tasks
        </Txt>
        <Button variant="ghost" size="icon-sm" aria-label="Close tasks" onClick={onClose}>
          <IconCrossMedium />
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {tasks.length === 0 ? (
          <EmptyState variant="fill" titleSlot="No tasks yet" />
        ) : (
          <ThreadList aria-label="Tasks" embedded>
            <ThreadListItems>
              {tasks.toReversed().map(({ message }) => (
                <ThreadListItem key={message.id} multiline onClick={() => onTaskClick(message.id)}>
                  <span className="flex min-w-0 flex-col items-start gap-1 py-1">
                    <Txt as="span" variant="body-sm" truncate className="max-w-full">
                      {message.labels.title ?? message.text}
                    </Txt>
                    {message.task && <TaskState task={message.task} />}
                  </span>
                </ThreadListItem>
              ))}
            </ThreadListItems>
          </ThreadList>
        )}
      </div>
      <div className="shrink-0 px-4 pt-2 pb-4">
        <AddTask onAddTask={onAddTask} />
      </div>
    </div>
  );
}
