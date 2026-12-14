import { MastraClient } from '@mastra/client-js';
import type { GroupTask } from '@mastra/client-js';
import { useEffect, useState } from 'react';

const group = new MastraClient({ baseUrl: window.location.origin }).getGroup('bot');
type Room = Awaited<ReturnType<ReturnType<typeof group.getConversation>['details']>>;

const channel = group
  .listConversations()
  .then(async list => group.getConversation(list.findLast(c => !c.parentThreadId)?.id ?? (await group.createConversation({ title: 'channel' })).id));

export function App() {
  const [room, setRoom] = useState<Room>();
  const [tasks, setTasks] = useState<GroupTask[]>([]);
  const [threads, setThreads] = useState<Record<string, Room>>({});
  const [panel, setPanel] = useState<string>();
  const [replying, setReplying] = useState<string>();
  const [draft, setDraft] = useState('');

  async function refresh() {
    const conversation = await channel;
    const [next, board] = await Promise.all([conversation.details(), conversation.listTasks()]);
    const opened = await Promise.all(
      board.flatMap(task => (task.threadId ? [group.getConversation(task.threadId).details()] : [])),
    );
    setRoom(next);
    setTasks(board);
    setThreads(Object.fromEntries(opened.map(thread => [thread.id, thread])));
  }

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      await refresh();
      const reader = (await (await channel).subscribe(controller.signal)).getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) return;
        if (value.type === 'participant.started') setReplying(value.handle);
        else if (value.type === 'participant.finished') setReplying(undefined);
        else if (value.type !== 'message.delta') void refresh();
      }
    })().catch(error => controller.signal.aborted || console.error(error));
    return () => controller.abort();
  }, []);

  const status = (task: GroupTask) => {
    if (task.status === 'completed') return 'done';
    if (task.threadId && threads[task.threadId]?.resolved) return 'ready to mark done';
    if (task.threadId || task.status === 'in_progress') return 'working';
    return 'to do';
  };
  const markDone = async (task: GroupTask) => {
    await (await channel).updateTask({ taskId: task.id, status: 'completed' });
    await refresh();
  };
  const send = async () => {
    const content = draft.trim();
    if (!content) return;
    setDraft('');
    await (await channel).post({ content });
  };

  const open = tasks.find(task => task.id === panel);
  const thread = open?.threadId ? threads[open.threadId] : undefined;

  return (
    <div className="app">
      <main className="channel">
        <header>
          <h1>channel</h1>
          <button className={panel === 'tasks' ? 'on' : ''} onClick={() => setPanel(panel === 'tasks' ? undefined : 'tasks')}>
            Tasks
          </button>
        </header>
        <ol className="messages">
          {room?.messages.map(message => {
            const task = tasks.find(t => t.id === message.taskId);
            return (
              <li key={message.id} className={message.role}>
                <span className="sender">{message.sender}</span>
                <p>{message.content}</p>
                {task && message.sender === task.createdBy && (
                  <div className="task">
                    <button onClick={() => setPanel(task.id)}>
                      {task.content} · {status(task)}
                    </button>
                    {status(task) === 'ready to mark done' && <button onClick={() => markDone(task)}>Mark done</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {replying && <p className="replying">{replying} is replying…</p>}
        <form
          onSubmit={event => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            value={draft}
            placeholder="Message the channel"
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button type="submit">Send</button>
        </form>
      </main>
      {panel === 'tasks' && (
        <aside>
          <header>
            <h2>Tasks</h2>
            <button onClick={() => setPanel(undefined)}>Close</button>
          </header>
          <ul className="tasks">
            {tasks.map(task => (
              <li key={task.id}>
                <button className="title" onClick={() => setPanel(task.id)}>
                  {task.content}
                </button>
                <span className="status">{status(task)}</span>
                {status(task) === 'ready to mark done' && <button onClick={() => markDone(task)}>Mark done</button>}
              </li>
            ))}
          </ul>
        </aside>
      )}
      {open && (
        <aside>
          <header>
            <h2>{open.content}</h2>
            <button onClick={() => setPanel(undefined)}>Close</button>
          </header>
          <p className="status">{status(open)}</p>
          <ol className="messages">
            {thread?.messages.map(message => (
              <li key={message.id} className={message.role}>
                <span className="sender">{message.sender}</span>
                <p>{message.content}</p>
              </li>
            ))}
          </ol>
          {thread?.resolved && (
            <p className="note">Groups close a task thread after the worker's turn, so this thread takes no replies.</p>
          )}
          {status(open) === 'ready to mark done' && <button onClick={() => markDone(open)}>Mark done</button>}
        </aside>
      )}
    </div>
  );
}
