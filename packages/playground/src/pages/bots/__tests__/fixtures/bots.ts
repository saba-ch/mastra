import type {
  Me,
  MessageView,
  RouteResponse,
  TasksPage,
  ThreadSummaryView,
  ThreadView,
  ThreadsPage,
} from '@mastra/client-js';

export const bots: RouteResponse<'GET /bots'> = [
  { id: 'general', name: 'General', agent: 'main-agent', threadAgent: 'thread-agent' },
  { id: 'support', agent: 'main-agent', threadAgent: 'thread-agent' },
];

export const me: Me = {
  actor: 'mastra:user:user',
  principal: 'mastra:user:user',
  kind: 'person',
  handle: 'ada',
  name: 'ada',
  avatar: null,
  profile: null,
  expiresAt: null,
  can: { '*': ['read', 'post'] },
};

export const message = (id: string, fields: Partial<MessageView> = {}): MessageView => ({
  id,
  channel: 'general',
  text: `message ${id}`,
  re: null,
  replyTo: null,
  thread: `thread-${id}`,
  labels: {},
  reactions: {},
  by: { actor: 'board:client:general', principal: 'board:client:general', profile: null },
  noSync: false,
  origin: null,
  from: null,
  createdAt: new Date(Date.UTC(2026, 11, 12, 12, 0, Number(id))).toISOString(),
  editedAt: null,
  deleted: false,
  undelivered: {},
  attachments: [],
  links: [],
  version: Number(id),
  revision: Number(id),
  author: { kind: 'deployment', handle: 'general', name: 'general', avatar: null },
  blocks: [],
  ...fields,
});

export const byAda: Partial<MessageView> = {
  by: { actor: 'mastra:user:user', principal: 'mastra:user:user', profile: null },
  author: { kind: 'person', handle: 'ada', name: 'ada', avatar: null, verified: true },
};

export const byBen: Partial<MessageView> = {
  by: { actor: 'mastra:user:ben', principal: 'mastra:user:ben', profile: null },
  author: { kind: 'person', handle: 'ben', name: 'ben', avatar: null, verified: true },
};

export const task = (fields: Partial<NonNullable<MessageView['task']>>): NonNullable<MessageView['task']> => ({
  state: 'ready',
  owner: 'board:client:general',
  by: 'board:client:general',
  for: null,
  epoch: 1,
  blocked: null,
  result: null,
  reason: null,
  needs: [],
  claim: null,
  ...fields,
});

export const summary = (root: MessageView, replies = 0, last: MessageView | null = null): ThreadSummaryView => ({
  message: root,
  replies,
  last,
});

export const page = (threads: ThreadSummaryView[], older: string | null = null): ThreadsPage => ({
  threads,
  cursor: '100',
  older,
});

export const awaitingTask = message('52', {
  text: 'the login page redirects twice, can you fix it?',
  labels: { title: 'Fix the login redirect', message: '72' },
  task: task({
    state: 'blocked',
    blocked: { kind: 'awaiting_approval', reason: 'The callback ran twice; fixed in auth/callback.ts.' },
  }),
});

/** Each task the bot made from a message of ada's, with a title, and its line on the bot's message that starts it. */
export const tasksInEveryState: ThreadsPage = page([
  summary(message('40', { ...byAda, text: 'the login page redirects twice, can you fix it?' })),
  summary(
    message('50', {
      text: 'rotate the staging keys',
      labels: { title: 'Rotate the staging keys', message: '70' },
      task: task({}),
    }),
  ),
  summary(
    message('51', {
      text: 'update the changelog',
      labels: { title: 'Update the changelog', message: '71' },
      task: task({ state: 'claimed' }),
    }),
    1,
  ),
  summary(awaitingTask, 3),
  summary(
    message('53', {
      text: 'check the backup job',
      labels: { title: 'Check the backup job', message: '73' },
      task: task({ state: 'blocked', blocked: { kind: 'needs_input', reason: 'Waiting for a reply.' } }),
    }),
  ),
  summary(
    message('54', {
      text: 'ship the release',
      labels: { title: 'Ship the release', message: '74' },
      task: task({ state: 'completed', result: 'Released 1.2.0.' }),
    }),
    2,
  ),
  summary(message('55', { ...byAda, text: 'rename the bucket', task: task({ by: 'mastra:user:user' }) })),
  summary(message('70', { text: 'On it: rotating the keys.' })),
  summary(message('71', { text: 'On it: updating the changelog.' })),
  summary(message('72', { text: 'On it. I started a thread for this.' })),
  summary(message('73', { text: 'On it: checking the backup job.' })),
  summary(message('74', { text: 'On it: shipping the release.' })),
  summary(message('80', { text: 'Done. The callback ran twice; the fix is in auth/callback.ts.' })),
]);

export const thread: ThreadView = {
  message: awaitingTask,
  replies: [
    message('60', { re: '52', text: 'Found it: the callback runs twice.' }),
    message('61', { ...byAda, re: '52', text: 'is it on staging?' }),
  ],
  cursor: '100',
};

export const tasks: TasksPage = {
  tasks: tasksInEveryState.threads.filter(({ message }) => message.task),
  cursor: '100',
};
