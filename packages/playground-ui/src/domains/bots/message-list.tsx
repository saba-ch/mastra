import type { Me, MessageView } from '@mastra/client-js';
import type { Pending } from '@mastra/react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ThreadItem } from './thread-item';
import { Button } from '@/ds/components/Button';
import { ChatShell } from '@/ds/components/ChatShell';
import {
  Composer,
  ComposerActions,
  ComposerActionsEnd,
  ComposerActionsStart,
  ComposerBox,
  ComposerInput,
  ComposerRing,
} from '@/ds/components/Composer';
import { MarkdownRenderer } from '@/ds/components/MarkdownRenderer';
import { Message } from '@/ds/components/Message';
import { MessageScrollerItem } from '@/ds/components/MessageScroller';
import { PendingIndicator } from '@/ds/components/PendingIndicator';
import { Skeleton } from '@/ds/components/Skeleton';
import { Txt } from '@/ds/components/Txt';
import { IconArrowCornerDownRight } from '@/ds/icons/central/IconArrowCornerDownRight';
import { IconArrowUp } from '@/ds/icons/central/IconArrowUp';
import { IconStopCircle } from '@/ds/icons/central/IconStopCircle';

export interface MessageListProps {
  /**
   * The channel's top-level messages, or a thread's replies, oldest first. A task whose label `message` names one of
   * them is drawn on a line above that message; any other task on a line of its own, where it was posted.
   */
  messages: MessageView[];
  /** Posts on their way, shown after the messages. A failed one offers Retry. */
  pending: Pending[];
  /** The viewer: their own posts sit on the right. */
  me: Me;
  /** The bot is writing: a typing indicator closes the list. */
  typing: boolean;
  /** The bot is running a turn: with nothing typed, the send button stops it. */
  isRunning: boolean;
  cancelRun: () => Promise<unknown>;
  sendMessage: (args: { message: string; id?: string }) => void;
  /** There are earlier messages: scrolling to the top loads them. */
  hasNextPage?: boolean;
  fetchNextPage?: () => Promise<unknown>;
  /** Where a task's thread opens. */
  taskHref?: (taskId: string) => string;
  /** Marks a task done from its line. */
  onMarkDone?: (taskId: string) => Promise<unknown>;
  /** The bot's name: an empty list then greets with it, with the composer under the greeting. */
  welcome?: string;
  placeholder?: string;
  /** A bar above the messages, its content in line with them. */
  header?: ReactNode;
}

/** A channel, or a thread: its messages and task lines with the composer docked under them. */
export function MessageList({
  messages,
  pending,
  me,
  typing,
  isRunning,
  cancelRun,
  sendMessage,
  hasNextPage,
  fetchNextPage,
  taskHref,
  onMarkDone,
  welcome,
  placeholder = 'Message',
  header,
}: MessageListProps) {
  const [text, setText] = useState('');
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const landing = Boolean(welcome) && messages.length === 0 && pending.length === 0 && !typing;
  const shown = new Set(messages.map(message => message.id));
  const lines = messages.filter(message => message.task && shown.has(message.labels.message ?? ''));
  const started = Object.groupBy(lines, line => line.labels.message ?? '');

  const send = () => {
    if (!text.trim()) return;
    sendMessage({ message: text.trim() });
    setText('');
  };

  return (
    <ChatShell
      className="h-full"
      scroller={{
        autoScroll: true,
        preserveScrollOnPrepend: true,
        onReachStart:
          hasNextPage && fetchNextPage
            ? () => {
                setLoadingEarlier(true);
                void fetchNextPage()
                  .catch(() => {})
                  .finally(() => setLoadingEarlier(false));
              }
            : undefined,
      }}
    >
      {header && (
        <ChatShell.Bar>
          {/* Padded as ChatShell.Viewport is, scrollbar gutter included, so the column lines up with the messages. */}
          <div className="[scrollbar-gutter:stable_both-edges] overflow-hidden border-b border-border px-(--chat-edge) py-3">
            <ChatShell.Column>{header}</ChatShell.Column>
          </div>
        </ChatShell.Bar>
      )}
      <ChatShell.Stage>
        <ChatShell.Viewport>
          <ChatShell.Content className={landing ? 'flex-none' : undefined}>
            {loadingEarlier && (
              <ChatShell.Column aria-busy="true" aria-label="Loading earlier messages">
                <div className="flex flex-col gap-2 py-3">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              </ChatShell.Column>
            )}
            {!landing && (
              <ChatShell.Transcript className="flex-1">
                <div className="flex flex-1 flex-col gap-4 py-4">
                  {messages
                    .filter(message => !lines.includes(message))
                    .map(message => (
                      <MessageScrollerItem key={message.id} messageId={message.id}>
                        {message.task ? (
                          <ThreadItem
                            message={message}
                            task={message.task}
                            href={taskHref?.(message.id)}
                            onMarkDone={onMarkDone && (() => onMarkDone(message.id))}
                          />
                        ) : message.by.actor === me.actor ? (
                          <Message from="user" flush>
                            <MarkdownRenderer>{message.text}</MarkdownRenderer>
                          </Message>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            {started[message.id]?.map(
                              line =>
                                line.task && (
                                  <div key={line.id} className="flex max-w-full min-w-0 items-center gap-1.5 pl-3">
                                    <IconArrowCornerDownRight
                                      aria-hidden
                                      tone="muted"
                                      className="size-icon-xs shrink-0"
                                    />
                                    <ThreadItem
                                      message={line}
                                      task={line.task}
                                      href={taskHref?.(line.id)}
                                      onMarkDone={onMarkDone && (() => onMarkDone(line.id))}
                                    />
                                  </div>
                                ),
                            )}
                            {message.author?.kind === 'person' && (
                              <Txt as="span" variant="label" tone="muted">
                                {message.author.name ?? message.author.handle}
                              </Txt>
                            )}
                            <Message from="assistant" bubble flush>
                              <MarkdownRenderer>{message.text}</MarkdownRenderer>
                            </Message>
                          </div>
                        )}
                      </MessageScrollerItem>
                    ))}
                  {pending.map(post => (
                    <MessageScrollerItem key={post.id} messageId={post.id}>
                      <Message
                        from="user"
                        flush
                        pending
                        footer={
                          post.failed && (
                            <div className="flex items-center gap-1">
                              <Txt as="span" variant="caption" tone="destructive">
                                Failed to send
                              </Txt>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => sendMessage({ message: post.text, id: post.id })}
                              >
                                Retry
                              </Button>
                            </div>
                          )
                        }
                      >
                        <MarkdownRenderer>{post.text}</MarkdownRenderer>
                      </Message>
                    </MessageScrollerItem>
                  ))}
                  {typing && <PendingIndicator delayed />}
                </div>
              </ChatShell.Transcript>
            )}
          </ChatShell.Content>
          <ChatShell.Dock landing={landing ? 'center' : undefined}>
            {!landing && <ChatShell.ScrollButton busy={isRunning} />}
            <ChatShell.Column composer>
              <div className="flex flex-col gap-6">
                {landing && (
                  <Txt
                    as="h2"
                    variant="display"
                    tone="muted"
                    align="center"
                    wrap="balance"
                    className="mx-auto max-w-2xl"
                  >
                    What can <span className="font-medium text-foreground">{welcome}</span> do for you today?
                  </Txt>
                )}
                <Composer
                  onSubmit={event => {
                    event.preventDefault();
                    send();
                  }}
                >
                  <ComposerRing busy={isRunning}>
                    <ComposerBox>
                      <ComposerInput
                        aria-label={placeholder}
                        placeholder={placeholder}
                        value={text}
                        onChange={event => setText(event.target.value)}
                        onKeyDown={event => {
                          if (event.nativeEvent.isComposing || event.key !== 'Enter' || event.shiftKey) return;
                          event.preventDefault();
                          send();
                        }}
                      />
                      <ComposerActions>
                        <ComposerActionsStart />
                        <ComposerActionsEnd>
                          {isRunning && !text.trim() ? (
                            <Button
                              type="button"
                              variant="primary"
                              size="icon-md"
                              tooltip="Stop"
                              aria-label="Stop"
                              onClick={event => {
                                // Send turns into Stop under the pointer: a double-click on Send must not stop.
                                if (event.detail > 1) return;
                                void cancelRun().catch(() => {});
                              }}
                            >
                              <IconStopCircle />
                            </Button>
                          ) : (
                            <Button
                              type="submit"
                              variant="primary"
                              size="icon-md"
                              tooltip="Send"
                              aria-label="Send message"
                              disabled={!text.trim()}
                            >
                              <IconArrowUp />
                            </Button>
                          )}
                        </ComposerActionsEnd>
                      </ComposerActions>
                    </ComposerBox>
                  </ComposerRing>
                </Composer>
              </div>
            </ChatShell.Column>
          </ChatShell.Dock>
        </ChatShell.Viewport>
      </ChatShell.Stage>
    </ChatShell>
  );
}
