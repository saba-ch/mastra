import { Button } from '@mastra/playground-ui/components/Button';
import { EmptyState } from '@mastra/playground-ui/components/EmptyState';
import { PageLayout } from '@mastra/playground-ui/components/PageLayout';
import { Skeleton } from '@mastra/playground-ui/components/Skeleton';
import { AgentChatLoadingSkeleton } from '@mastra/playground-ui/domains/agents/chat/agent-loading-skeletons';
import { AgentPanelLayout } from '@mastra/playground-ui/domains/agents/chat/agent-panel-layout';
import { MessageList } from '@mastra/playground-ui/domains/bots/message-list';
import { TasksPanel } from '@mastra/playground-ui/domains/bots/tasks-panel';
import { ThreadPanel } from '@mastra/playground-ui/domains/bots/thread-panel';
import { useBotChat } from '@mastra/react';
import { useBots, useBotTasks } from '@mastra/react/hooks/bots';
import { Link, useMatch, useNavigate, useParams } from 'react-router';
import { PageBreadcrumbs } from '@/components/ui/page-breadcrumbs';
import { navCrumb } from '@/domains/navigation/crumbs';

function Thread({ botId, taskId }: { botId: string; taskId: string }) {
  const navigate = useNavigate();
  const thread = useBotChat({ botId, taskId });

  if (thread.error) {
    return (
      <EmptyState
        tone="error"
        variant="fill"
        titleSlot="Failed to load the thread"
        descriptionSlot={thread.error.message}
      />
    );
  }
  if (!thread.message || !thread.me) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading the thread">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
      </div>
    );
  }

  return (
    <ThreadPanel
      {...thread}
      task={thread.message}
      me={thread.me}
      onClose={() => navigate(`/bots/${botId}`)}
      tracesHref={`/traces?filterThreadId=${encodeURIComponent(`bot:${botId}:${taskId}`)}`}
    />
  );
}

function Tasks({ botId }: { botId: string }) {
  const navigate = useNavigate();
  const { data: tasks, error, createTask } = useBotTasks({ botId });

  if (error) {
    return <EmptyState tone="error" variant="fill" titleSlot="Failed to load tasks" descriptionSlot={error.message} />;
  }
  if (!tasks) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Loading tasks">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    );
  }

  return (
    <TasksPanel
      tasks={tasks}
      onTaskClick={taskId => navigate(`/bots/${botId}/tasks/${taskId}`)}
      onAddTask={text => createTask({ text })}
      onClose={() => navigate(`/bots/${botId}`)}
    />
  );
}

function Channel({ botId }: { botId: string }) {
  const navigate = useNavigate();
  const taskId = useMatch('/bots/:botId/tasks/:taskId')?.params.taskId;
  const tasksOpen = Boolean(useMatch('/bots/:botId/tasks'));
  const channel = useBotChat({ botId });
  const { completeTask } = useBotTasks({ botId });
  const name = useBots().data?.find(bot => bot.id === botId)?.name ?? botId;

  let panel;
  if (taskId) panel = <Thread key={taskId} botId={botId} taskId={taskId} />;
  else if (tasksOpen) panel = <Tasks botId={botId} />;

  let body;
  if (channel.error) {
    body = (
      <EmptyState
        tone="error"
        variant="fill"
        titleSlot="Failed to load the channel"
        descriptionSlot={channel.error.message}
      />
    );
  } else if (channel.isLoading || !channel.me) {
    body = <AgentChatLoadingSkeleton />;
  } else {
    body = (
      <MessageList
        {...channel}
        me={channel.me}
        taskHref={id => `/bots/${botId}/tasks/${id}`}
        onMarkDone={completeTask}
        welcome={name}
        placeholder={`Message ${name}`}
      />
    );
  }

  return (
    <PageLayout
      variant="page"
      body="fixed"
      breadcrumbs={<PageBreadcrumbs crumbs={[navCrumb('/bots'), { id: 'bot', label: name }]} />}
      headerActions={
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            render={<Link to={`/traces?filterThreadId=${encodeURIComponent(`bot:${botId}`)}`} />}
          >
            Traces
          </Button>
          <Button
            variant={tasksOpen ? 'subtle' : 'ghost'}
            size="sm"
            aria-pressed={tasksOpen}
            onClick={() => navigate(tasksOpen ? `/bots/${botId}` : `/bots/${botId}/tasks`)}
          >
            Tasks
          </Button>
        </div>
      }
    >
      <h1 className="sr-only">{name}</h1>
      <AgentPanelLayout
        agentId={`bot:${botId}`}
        rightSlot={panel}
        rightDrawerLabel={taskId ? 'Thread' : 'Tasks'}
        onRightClose={() => navigate(`/bots/${botId}`)}
      >
        {body}
      </AgentPanelLayout>
    </PageLayout>
  );
}

export default function Bot() {
  const { botId } = useParams();
  if (!botId) return null;
  return <Channel key={botId} botId={botId} />;
}
