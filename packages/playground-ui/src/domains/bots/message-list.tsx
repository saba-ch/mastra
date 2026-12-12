import type { Me, MessageView, ThreadSummaryView } from '@mastra/client-js';
import type { Pending } from '@mastra/react';
import { useState } from 'react';
import { ThreadItem } from './thread-item';
import { SenderAvatar } from '@/domains/chat/transcript/components/MessageSender';
import { Button } from '@/ds/components/Button';
import { ChatShell } from '@/ds/components/ChatShell';
import { Composer, ComposerActions, ComposerActionsEnd, ComposerBox, ComposerInput } from '@/ds/components/Composer';
import { EmptyState } from '@/ds/components/EmptyState';
import { MarkdownRenderer } from '@/ds/components/MarkdownRenderer';
import { Message } from '@/ds/components/Message';
import { MessageScrollerItem } from '@/ds/components/MessageScroller';
import { PendingIndicator } from '@/ds/components/PendingIndicator';
import { Txt } from '@/ds/components/Txt';
import { IconArrowUp } from '@/ds/icons/central/IconArrowUp';

export interface MessageListProps {
  /** The channel's top-level messages, or a thread's replies, oldest first. */
  messages: MessageView[];
  /** Posts on their way, shown after the messages. A failed one offers Retry. */
  pending: Pending[];
  /** Each top-level message's reply count, by its id. */
  threads: Record<string, ThreadSummaryView>;
  /** The viewer: their own posts sit on the right. */
  me: Me;
  /** The bot is writing: a typing indicator closes the list. */
  typing: boolean;
  sendMessage: (args: { message: string; id?: string }) => void;
  /** There are earlier messages: Load earlier shows at the top. */
  hasNextPage?: boolean;
  fetchNextPage?: () => Promise<unknown>;
  /** Opens a task's thread. */
  onTaskClick?: (taskId: string) => void;
  /** Marks a task done from its card. */
  onMarkDone?: (taskId: string) => void;
  placeholder?: string;
}

/** A channel, or a thread: its messages and task cards with the composer docked under them. */
export function MessageList({
  messages,
  pending,
  threads,
  me,
  typing,
  sendMessage,
  hasNextPage,
  fetchNextPage,
  onTaskClick,
  onMarkDone,
  placeholder = 'Message',
}: MessageListProps) {
  const [text, setText] = useState('');
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const send = () => {
    if (!text.trim()) return;
    sendMessage({ message: text.trim() });
    setText('');
  };

  return (
    <ChatShell className="h-full" scroller={{ autoScroll: true, preserveScrollOnPrepend: true }}>
      <ChatShell.Stage>
        <ChatShell.Viewport>
          <ChatShell.Content>
            <ChatShell.Transcript className="flex-1">
              <div className="flex flex-1 flex-col gap-4 py-4">
                {hasNextPage && fetchNextPage && (
                  <div className="flex justify-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={loadingEarlier}
                      onClick={() => {
                        setLoadingEarlier(true);
                        void fetchNextPage().finally(() => setLoadingEarlier(false));
                      }}
                    >
                      Load earlier
                    </Button>
                  </div>
                )}
                {messages.length === 0 && pending.length === 0 && !typing && (
                  <EmptyState variant="fill" titleSlot="No messages yet" />
                )}
                {messages.map(message => (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    {message.by.actor === me.actor && !message.task ? (
                      <Message from="user" flush>
                        <MarkdownRenderer>{message.text}</MarkdownRenderer>
                      </Message>
                    ) : (
                      <div className="flex items-start gap-2">
                        <SenderAvatar
                          author={{
                            id: message.by.actor,
                            name: message.author?.name ?? message.by.actor,
                            avatarUrl: message.author?.avatar ?? undefined,
                          }}
                        />
                        <Message from="assistant" flush className="flex-1">
                          <div className="flex flex-col gap-1">
                            <Txt as="span" variant="label">
                              {message.author?.name ?? message.by.actor}
                            </Txt>
                            {message.task ? (
                              <ThreadItem
                                message={message}
                                task={message.task}
                                replies={threads[message.id]?.replies ?? 0}
                                onClick={() => onTaskClick?.(message.id)}
                                onMarkDone={onMarkDone && (() => onMarkDone(message.id))}
                              />
                            ) : (
                              <MarkdownRenderer>{message.text}</MarkdownRenderer>
                            )}
                          </div>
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
          </ChatShell.Content>
          <ChatShell.Dock>
            <ChatShell.ScrollButton />
            <ChatShell.Column composer>
              <Composer
                onSubmit={event => {
                  event.preventDefault();
                  send();
                }}
              >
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
                    <ComposerActionsEnd>
                      <Button
                        type="submit"
                        variant="primary"
                        size="icon-sm"
                        disabled={!text.trim()}
                        aria-label="Send message"
                      >
                        <IconArrowUp />
                      </Button>
                    </ComposerActionsEnd>
                  </ComposerActions>
                </ComposerBox>
              </Composer>
            </ChatShell.Column>
          </ChatShell.Dock>
        </ChatShell.Viewport>
      </ChatShell.Stage>
    </ChatShell>
  );
}
