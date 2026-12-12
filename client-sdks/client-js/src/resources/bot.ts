import type { BoardEventView, Me, MessageView, TaskClaim, TasksPage, ThreadsPage, ThreadView } from '@mastra/core/bot';
import type { ClientOptions } from '../types';
import { isTerminalReconnectError } from '../utils';
import { createSseJsonTransform } from '../utils/stream-transforms';

import { BaseResource } from './base';

/** A bot's channel on Mastra's board: its posts, its tasks and their threads, and its live feed. */
export class Bot extends BaseResource {
  constructor(
    options: ClientOptions,
    private botId: string,
  ) {
    super(options);
  }

  /** Who the board takes the caller to be. A message is the caller's own when `message.by.actor === me.actor`. */
  getMe(): Promise<Me> {
    return this.request('/board/me');
  }

  /** A page of the channel's top-level messages with their reply counts, the latest 50, or those before `before`, a page's `older`. */
  listPosts({ before }: { before?: string } = {}): Promise<ThreadsPage> {
    return this.request(`/board/threads?${new URLSearchParams({ channel: this.botId, ...(before && { before }) })}`);
  }

  /** A task's message and the replies in its thread, oldest first. */
  getThread(taskId: string): Promise<ThreadView> {
    return this.request(`/board/messages/${encodeURIComponent(taskId)}`);
  }

  /**
   * The channel's events after `after`, as they happen, until `signal` aborts. Each carries the message it concerns
   * as it is afterwards. A dropped connection is opened again from the last event's cursor, after 1 s, doubling up
   * to 30 s while it keeps failing; a refusal (4xx) ends the feed with that error.
   */
  async *events({ after, signal }: { after?: string; signal?: AbortSignal } = {}): AsyncGenerator<BoardEventView> {
    let cursor = after;
    let delay = 1000;
    while (!signal?.aborted) {
      try {
        const response: Response = await this.request(
          `/board/events?${new URLSearchParams({ channel: this.botId, ...(cursor && { after: cursor }) })}`,
          { stream: true, retries: 0, signal, headers: { accept: 'text/event-stream' } },
        );
        delay = 1000;
        const reader = response.body!.pipeThrough(createSseJsonTransform<BoardEventView>()).getReader();
        try {
          for (let read = await reader.read(); !read.done; read = await reader.read()) {
            cursor = read.value.cursor;
            yield read.value;
          }
        } finally {
          // A stream that failed rejects its cancel with the same error, which the catch below already handles.
          void reader.cancel().catch(() => {});
        }
      } catch (error) {
        if (signal?.aborted) return;
        if (isTerminalReconnectError(error)) throw error;
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 30_000);
      }
    }
  }

  /** Posts in the channel, or with `taskId` in that task's thread. `id` is the caller's, so a retry posts once. */
  createPost({ id, text, taskId }: { id: string; text: string; taskId?: string }): Promise<{ message: MessageView }> {
    return this.request('/board/messages', {
      method: 'POST',
      body: taskId ? { re: taskId, text, id } : { channel: this.botId, text, id },
    });
  }

  /** Every task in the channel, whatever its state, oldest first. */
  listTasks(): Promise<TasksPage> {
    return this.request(`/board/tasks?${new URLSearchParams({ channel: this.botId, state: 'all' })}`);
  }

  /** Posts a task a person wrote. `id` is the caller's, so a retry adds it once. */
  createTask({ id, text }: { id: string; text: string }): Promise<{ task: MessageView }> {
    return this.request('/board/tasks', { method: 'POST', body: { channel: this.botId, text, id } });
  }

  /** Marks a task done as the caller, with `result`, the note its thread's agent proposed it with. */
  async completeTask({ taskId, result }: { taskId: string; result?: string }): Promise<{ task: MessageView }> {
    const path = `/board/tasks/${encodeURIComponent(taskId)}`;
    await this.request(`${path}/unblock`, { method: 'POST' });
    const { claim } = await this.request<{ claim: TaskClaim }>(`${path}/claim`, { method: 'POST', body: {} });
    return this.request(`${path}/complete`, {
      method: 'POST',
      body: { epoch: claim.epoch, token: claim.token, result },
    });
  }

  /** Stops the running turn of a task's session, or of the main session without `taskId`. */
  abortThread({ taskId }: { taskId?: string } = {}): Promise<{ aborted: boolean }> {
    return this.request(`/bots/${encodeURIComponent(this.botId)}/abort`, { method: 'POST', body: { taskId } });
  }
}
