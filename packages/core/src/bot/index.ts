import { hasToolCall } from '@internal/ai-sdk-v5';
import type { ClaimedTask } from '@vercel/board';
import { z } from 'zod';

import type { Agent } from '../agent';
import type { ToolsInput } from '../agent/types';
import type { Mastra } from '../mastra';
import { MASTRA_THREAD_ID_KEY, RequestContext } from '../request-context';
import { createTool } from '../tools';
import { instructions, notPosted, threadInstructions, threadNotPosted } from './instructions';

export type {
  BoardEventView,
  Me,
  MessageView,
  TaskClaim,
  TasksPage,
  ThreadSummaryView,
  ThreadView,
  ThreadsPage,
} from '@vercel/board';

/** A chat channel on Mastra's board, answered by two agents. */
export class Bot {
  id: string;
  name?: string;
  agent: Agent<any, any, any, any>;
  threadAgent: Agent<any, any, any, any>;
  #mastra?: Mastra;
  #controller?: AbortController;
  #loop?: Promise<void>;

  constructor({
    id,
    name,
    agent,
    threadAgent,
  }: {
    id: string;
    name?: string;
    agent: Agent<any, any, any, any>;
    threadAgent: Agent<any, any, any, any>;
  }) {
    this.id = id;
    this.name = name;
    this.agent = agent;
    this.threadAgent = threadAgent;
  }

  __registerMastra(mastra: Mastra): void {
    this.#mastra = mastra;
  }

  /** Follows the bot's channel from its stored cursor until `stop()`, and resolves once it is reading. */
  async start(): Promise<void> {
    if (this.#controller) return;
    const mastra = this.#mastra!;
    const controller = new AbortController();
    this.#controller = controller;
    const board = await mastra.getBoard();
    await board.createChannel(this.id);
    const memory = (await this.agent.getMemory())!;
    const resourceId = `bot:${this.id}`;
    const main = { threadId: resourceId, resourceId };
    const thread = (await memory.getThreadById(main)) ?? (await memory.createThread(main));

    const noReply = createTool({
      id: 'no_reply',
      description: 'Stay silent this turn, when no answer is needed. Nothing is posted and your turn ends.',
      inputSchema: z.object({ reason: z.string() }),
      execute: async () => 'Nothing was posted.',
    });

    const wake = async (agent: Agent<any, any, any, any>, text: string, message: string): Promise<unknown> => {
      const task = agent === this.threadAgent;
      const target = { resourceId, threadId: task ? `${resourceId}:${message}` : resourceId };
      const labels = task ? ['thread.working', 'thread.typing'] : ['working', 'typing'];
      const root = (await board.thread(message, { limit: 1 })).message;
      const open = task && ['ready', 'claimed', 'blocked'].includes(root.task?.state ?? '');
      const requestContext = new RequestContext();
      requestContext.set(MASTRA_THREAD_ID_KEY, target.threadId);
      let claim: ClaimedTask;
      let posted = false;
      const created: string[] = [];
      let nudges = 0;

      const end = async () => {
        await board.label(message, { unset: labels });
        if (open && (await board.thread(message, { limit: 1 })).message.task?.state === 'claimed')
          await claim.block('Waiting for a reply.', { kind: 'needs_input' });
      };

      const tools: ToolsInput = task
        ? {
            reply: createTool({
              id: 'reply',
              description: 'Post a message in your thread. The only way people see anything from you.',
              inputSchema: z.object({ text: z.string() }),
              execute: async ({ text }, context) => {
                await board.as(this.id).reply(message, { text, id: context.agent?.toolCallId });
                await board.label(message, { unset: ['thread.typing'] });
                return 'Posted.';
              },
            }),
            no_reply: noReply,
            ...(open && {
              propose_done: createTool({
                id: 'propose_done',
                description:
                  "Propose your thread's task as done, once the work it asks for is done. The task then waits for a person to mark it done; the note is what they see on it.",
                inputSchema: z.object({ note: z.string().describe('A sentence or two: what was done.') }),
                execute: async ({ note }) => {
                  await claim.block(note, { kind: 'awaiting_approval' });
                  return 'Proposed. A person marks it done.';
                },
              }),
            }),
          }
        : {
            post_message: createTool({
              id: 'post_message',
              description: 'Post a message in the channel. The only way people see anything from you.',
              inputSchema: z.object({ text: z.string() }),
              execute: async ({ text }, context) => {
                const post = await board.as(this.id).post(this.id, { text, id: context.agent?.toolCallId });
                await Promise.all(created.splice(0).map(id => board.label(id, { set: { message: post.id } })));
                await board.label(message, { unset: ['typing'] });
                return 'Posted.';
              },
            }),
            no_reply: noReply,
            create_task: createTool({
              id: 'create_task',
              description:
                'Add a task to the list, with the text of the message that asked for it and a short title. The next message you post shows the task above it. Returns its id.',
              inputSchema: z.object({
                message_id: z.string().describe('The id of the message in the channel that asked for it.'),
                title: z.string().max(60).describe('A few words that name the job, such as "Fetch top 5 HN stories".'),
              }),
              execute: async ({ message_id, title }, context) => {
                const { message: asked } = await board.thread(message_id, { limit: 1 });
                const { task } = await board
                  .as(this.id)
                  .tasks.create(this.id, { text: asked.text, labels: { title }, id: context.agent?.toolCallId });
                created.push(task.id);
                return `Added task ${task.id}.`;
              },
            }),
            list_tasks: createTool({
              id: 'list_tasks',
              description:
                "List this channel's tasks, each with its state. A blocked one also says what it waits for, needs_input (a reply) or awaiting_approval (a person to mark it done), and its note; a completed one, its result.",
              inputSchema: z.object({}),
              execute: async () => {
                const { tasks } = await board.tasks.list({ channel: this.id, state: 'all' });
                return tasks
                  .map(({ message }) =>
                    [
                      `[${message.id}] ${message.text} (${message.task?.state})`,
                      message.task?.blocked?.kind,
                      message.task?.blocked?.reason,
                      message.task?.result,
                    ]
                      .filter(Boolean)
                      .join(' '),
                  )
                  .join('\n');
              },
            }),
            complete_task: createTool({
              id: 'complete_task',
              description: "Mark a task done. Its result is the note its thread's agent proposed it with.",
              inputSchema: z.object({ task_id: z.string() }),
              execute: async ({ task_id }) => {
                const { message } = await board.thread(task_id, { limit: 1 });
                await board.as(this.id).tasks.unblock(task_id);
                const claim = await board.as(this.id).tasks.claim(task_id);
                await claim.complete(
                  message.task?.blocked?.kind === 'awaiting_approval' ? message.task.blocked.reason : undefined,
                );
                return 'Completed.';
              },
            }),
            start_thread: createTool({
              id: 'start_thread',
              description:
                "Start a thread: an agent of its own that works on a task and replies there. Put people's own words in context_message_ids, not in the brief.",
              inputSchema: z.object({
                task_id: z.string().describe('The id of a task on the list to work on.'),
                brief: z.string(),
                context_message_ids: z.array(z.string()).max(8).optional().describe('Ids of messages in the channel.'),
              }),
              execute: async ({ task_id, brief, context_message_ids = [] }) => {
                const copied = await Promise.all(
                  context_message_ids.map(async id => {
                    const { message } = await board.thread(id, { limit: 1 });
                    return `[${message.author?.handle}, ${message.createdAt}] ${message.text}`;
                  }),
                );
                await wake(
                  this.threadAgent,
                  `Brief from the main agent:\n${brief}\n\nMessages copied word for word:\n${copied.join('\n')}`,
                  task_id,
                );
                return `Started thread ${task_id}.`;
              },
            }),
            message_thread: createTool({
              id: 'message_thread',
              description:
                "Send a private note to a thread's agent. People do not see it. Put people's own words in context_message_ids, not in text.",
              inputSchema: z.object({
                thread_id: z.string(),
                text: z.string().max(8000),
                context_message_ids: z.array(z.string()).max(8).optional().describe('Ids of messages in the channel.'),
              }),
              execute: async ({ thread_id, text, context_message_ids = [] }) => {
                const copied = await Promise.all(
                  context_message_ids.map(async id => {
                    const { message } = await board.thread(id, { limit: 1 });
                    return `[${message.author?.handle}, ${message.createdAt}] ${message.text}`;
                  }),
                );
                await wake(
                  this.threadAgent,
                  `Note from the main agent:\n${text}\n\nMessages copied word for word:\n${copied.join('\n')}`,
                  thread_id,
                );
                return 'Sent.';
              },
            }),
            fetch_thread: createTool({
              id: 'fetch_thread',
              description: 'Read what was posted in a thread.',
              inputSchema: z.object({ thread_id: z.string() }),
              execute: async ({ thread_id }) => {
                const { message, replies } = await board.thread(thread_id);
                return [message, ...replies]
                  .map(m => `[${m.id}] ${m.author?.handle}, ${m.createdAt}: ${m.text}`)
                  .join('\n');
              },
            }),
            read_session: createTool({
              id: 'read_session',
              description:
                "Read what a thread's agent did in its session, oldest first: what it was sent, wrote, ran and got back. One line per message: its time, its role and its parts as stored, cut at 300 characters. 40 messages a page, from page 0.",
              inputSchema: z.object({ thread_id: z.string(), page: z.number().default(0) }),
              execute: async ({ thread_id, page }) => {
                const { messages } = await (await this.threadAgent.getMemory())!.recall({
                  threadId: `${resourceId}:${thread_id}`,
                  resourceId,
                  page,
                  perPage: 40,
                  orderBy: { field: 'createdAt', direction: 'ASC' },
                });
                return messages
                  .map(
                    message =>
                      `${message.createdAt.toISOString()} ${message.role} ${JSON.stringify(message.content.parts).slice(0, 300)}`,
                  )
                  .join('\n');
              },
            }),
          };

      return agent.queueMessage(text, {
        ...target,
        ifIdle: {
          behavior: 'wake',
          streamOptions: {
            system: task ? threadInstructions : instructions,
            toolsets: { bot: tools },
            maxSteps: 100,
            requestContext,
            prepareStep: async ({ stepNumber }) => {
              if (stepNumber !== 0) return;
              await board.label(message, { set: { [labels[0]!]: 'true', [labels[1]!]: 'true' } });
              if (!open) return;
              await board.as(this.id).tasks.unblock(message);
              claim = await board.as(this.id).tasks.claim(message, { lease: 3600 });
            },
            stopWhen: hasToolCall('no_reply'),
            onIterationComplete: async ({ toolResults, isFinal, finishReason }) => {
              if (toolResults.some(result => result.name === (task ? 'reply' : 'post_message'))) posted = true;
              if (!isFinal || finishReason !== 'stop' || posted || nudges === 2) return;
              nudges++;
              await agent.sendSignal({ type: 'reactive', contents: task ? threadNotPosted : notPosted }, target)
                .accepted;
              return { continue: true };
            },
            onFinish: end,
            onAbort: end,
            onError: async () => {
              await end();
              if (task) await wake(this.agent, `[${message}] thread "${root.text}" (${message}): turn failed`, message);
            },
          },
        },
      }).accepted;
    };

    let onState!: () => void;
    const reading = new Promise<void>(resolve => (onState = resolve));
    this.#loop = (async () => {
      for await (const event of board.events(
        { channel: this.id, after: thread.metadata?.cursor as string | undefined },
        { signal: controller.signal, onState },
      )) {
        const person = event.actor?.kind === 'person';
        if (event.type === 'task.created' && person) {
          const { message } = await board.thread(event.payload.id, { limit: 1 });
          await wake(this.threadAgent, `Task added by ${event.actor!.handle}:\n${message.text}`, message.id);
        }
        if (event.type === 'message.posted' && event.message && person) {
          const text = `[${event.message.id}] ${event.actor!.handle}: ${event.message.text}`;
          const { message } = await board.thread(event.message.re ?? event.message.id, { limit: 1 });
          if (event.message.re && message.task && !message.deleted) await wake(this.threadAgent, text, message.id);
          if (!event.message.re && !message.task) await wake(this.agent, text, message.id);
        }
        if (event.type === 'message.posted' && event.message?.re && event.actor?.id === `board:client:${this.id}`) {
          const { message } = await board.thread(event.message.re, { limit: 1 });
          await wake(
            this.agent,
            `[${event.message.id}] thread "${message.text}" (${message.id}): ${event.message.text}`,
            event.message.id,
          );
        }
        await memory.updateThreadMetadata({ threadId: main.threadId, update: () => ({ cursor: event.cursor }) });
      }
    })()
      .catch(error => {
        if (!controller.signal.aborted) mastra.getLogger()?.error(`Bot ${this.id} stopped`, { error });
      })
      .finally(onState);
    await reading;
  }

  async stop(): Promise<void> {
    this.#controller?.abort();
    await this.#loop;
    this.#controller = undefined;
  }
}
