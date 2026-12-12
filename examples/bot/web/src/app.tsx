import { BrandLoader } from '@mastra/playground-ui/components/BrandLoader';
import { Breadcrumb, Crumb } from '@mastra/playground-ui/components/Breadcrumb';
import { Button } from '@mastra/playground-ui/components/Button';
import { EmptyState } from '@mastra/playground-ui/components/EmptyState';
import { Field, FieldLabel } from '@mastra/playground-ui/components/Field';
import { Form } from '@mastra/playground-ui/components/Form';
import { Input } from '@mastra/playground-ui/components/Input';
import { LogoWithoutText } from '@mastra/playground-ui/components/Logo';
import { Notice } from '@mastra/playground-ui/components/Notice';
import { PageLayout } from '@mastra/playground-ui/components/PageLayout';
import { Skeleton } from '@mastra/playground-ui/components/Skeleton';
import { Txt } from '@mastra/playground-ui/components/Txt';
import { AgentChatLoadingSkeleton } from '@mastra/playground-ui/domains/agents/chat/agent-loading-skeletons';
import { AgentPanelLayout } from '@mastra/playground-ui/domains/agents/chat/agent-panel-layout';
import { MessageList } from '@mastra/playground-ui/domains/bots/message-list';
import { TasksPanel } from '@mastra/playground-ui/domains/bots/tasks-panel';
import { ThreadPanel } from '@mastra/playground-ui/domains/bots/thread-panel';
import { IconArrowBoxLeft } from '@mastra/playground-ui/icons/central/IconArrowBoxLeft';
import { IconArrowBoxRight } from '@mastra/playground-ui/icons/central/IconArrowBoxRight';
import type { LinkComponentProps } from '@mastra/playground-ui/lib/framework';
import { LinkComponentProvider } from '@mastra/playground-ui/lib/framework';
import { AppShell, MainCard } from '@mastra/playground-ui/new/layout/app-shell';
import { useBotChat } from '@mastra/react';
import {
  useAuthCapabilities,
  useCredentialsLogin,
  useCredentialsSignUp,
  useCurrentUser,
  useLogout,
} from '@mastra/react/hooks/auth';
import { useBotTasks } from '@mastra/react/hooks/bots';
import { forwardRef, useState } from 'react';
import { Link as RouterLink, useMatch, useNavigate } from 'react-router';

const botId = 'general';

const Link = forwardRef<HTMLAnchorElement, LinkComponentProps>(function Link({ href = '', ...props }, ref) {
  return <RouterLink ref={ref} to={href} {...props} />;
});

export function App() {
  const navigate = useNavigate();
  const capabilities = useAuthCapabilities();
  const { data: user, isLoading } = useCurrentUser();

  if (capabilities.isLoading || isLoading) return <BrandLoader fill="screen" />;

  return (
    <div className="bg-sidebar h-dvh">
      <AppShell>
        <MainCard>
          {capabilities.data?.enabled && !user ? (
            <SignIn signUpEnabled={capabilities.data.login?.signUpEnabled !== false} />
          ) : (
            <LinkComponentProvider Link={Link} navigate={navigate}>
              <Channel userId={user?.id} userName={user?.name ?? user?.email} />
            </LinkComponentProvider>
          )}
        </MainCard>
      </AppShell>
    </div>
  );
}

function SignIn({ signUpEnabled }: { signUpEnabled: boolean }) {
  const [signingUp, setSigningUp] = useState(false);
  const signIn = useCredentialsLogin();
  const signUp = useCredentialsSignUp();
  const { error, isPending } = signingUp ? signUp : signIn;

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto">
      <div className="w-full max-w-sm space-y-6 p-6">
        <div className="flex flex-col items-center space-y-2">
          <LogoWithoutText className="h-10 w-10" />
          <Txt as="h1" variant="heading" tone="ink">
            {signingUp ? 'Create your account' : `Sign in to ${botId}`}
          </Txt>
        </div>
        <Form
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const email = String(form.get('email'));
            const password = String(form.get('password'));
            if (signingUp) signUp.mutate({ email, password, name: String(form.get('name')) });
            else signIn.mutate({ email, password });
          }}
        >
          {signingUp && (
            <Field>
              <FieldLabel required>Name</FieldLabel>
              <Input name="name" autoComplete="name" required size="lg" />
            </Field>
          )}
          <Field>
            <FieldLabel required>Email</FieldLabel>
            <Input name="email" type="email" autoComplete="email" required size="lg" />
          </Field>
          <Field>
            <FieldLabel required>Password</FieldLabel>
            <Input
              name="password"
              type="password"
              autoComplete={signingUp ? 'new-password' : 'current-password'}
              required
              size="lg"
            />
          </Field>
          {error && (
            <div role="alert">
              <Notice variant="destructive">{error.message}</Notice>
            </div>
          )}
          <Button icon={<IconArrowBoxRight />} type="submit" loading={isPending} className="w-full" size="lg">
            {signingUp ? 'Create account' : 'Sign in'}
          </Button>
          {signUpEnabled && (
            <Button type="button" variant="ghost" className="w-full" onClick={() => setSigningUp(!signingUp)}>
              {signingUp ? 'I have an account' : 'Create an account'}
            </Button>
          )}
        </Form>
      </div>
    </div>
  );
}

function Thread({ taskId }: { taskId: string }) {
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

  return <ThreadPanel {...thread} task={thread.message} me={thread.me} onClose={() => navigate('/')} />;
}

function Tasks() {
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
      onTaskClick={taskId => navigate(`/tasks/${taskId}`)}
      onAddTask={text => createTask({ text })}
      onClose={() => navigate('/')}
    />
  );
}

function Channel({ userId, userName }: { userId?: string; userName?: string }) {
  const navigate = useNavigate();
  const taskId = useMatch('/tasks/:taskId')?.params.taskId;
  const tasksOpen = Boolean(useMatch('/tasks'));
  const channel = useBotChat({ botId });
  const { completeTask } = useBotTasks({ botId });
  const signOut = useLogout({ queryOptions: { onSuccess: () => window.location.assign('/') } });

  let panel;
  if (taskId) panel = <Thread key={taskId} taskId={taskId} />;
  else if (tasksOpen) panel = <Tasks />;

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
        taskHref={id => `/tasks/${id}`}
        onMarkDone={completeTask}
        welcome={botId}
        placeholder={`Message ${botId}`}
      />
    );
  }

  return (
    <PageLayout
      variant="page"
      body="fixed"
      breadcrumbs={
        <Breadcrumb>
          <Crumb as="span" isCurrent>
            {botId}
          </Crumb>
        </Breadcrumb>
      }
      headerActions={
        <div className="flex items-center gap-2">
          <Button
            variant={tasksOpen ? 'subtle' : 'ghost'}
            size="sm"
            aria-pressed={tasksOpen}
            onClick={() => navigate(tasksOpen ? '/' : '/tasks')}
          >
            Tasks
          </Button>
          {userId && (
            <>
              <Txt as="span" tone="muted" className="max-sm:hidden">
                {userName}
              </Txt>
              <Button
                variant="ghost"
                size="sm"
                icon={<IconArrowBoxLeft />}
                loading={signOut.isPending}
                onClick={() => signOut.mutate({ userId })}
              >
                Sign out
              </Button>
            </>
          )}
        </div>
      }
    >
      <h1 className="sr-only">{botId}</h1>
      <AgentPanelLayout
        agentId={`bot:${botId}`}
        rightSlot={panel}
        rightDrawerLabel={taskId ? 'Thread' : 'Tasks'}
        onRightClose={() => navigate('/')}
      >
        {body}
      </AgentPanelLayout>
    </PageLayout>
  );
}
