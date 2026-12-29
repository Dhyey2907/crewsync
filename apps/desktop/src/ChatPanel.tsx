// The room chat: everyone's messages, private ones, threads, and "@ai" for your own AI.
import {earlierInThread} from './aiTalk';
import {BridgeNote} from './BridgeSettings';
import {PictureButton} from './Pictures';
import {FileButton} from './ChatFiles';
import {useEffect, useRef, useState} from 'react';
import {onQuote} from './quote';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {List} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {Selector} from '@astryxdesign/core/Selector';
import {forTeammatesAi, systemName, threadsOf, type ChatMessage, type ClientMessage, type Poll, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import ChatMessageRow from './ChatMessageRow';
import {PinnedStrip, PollRow, StartVoteButton} from './Polls';
import {MentionPicker} from './Mentions';
import {usePref} from './chatPrefs';
import {useJump, useMarked} from './jump';

const PAGE = 60;

export function ChatPanel(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
  to: string; // '' for everyone, a member id for a private message, or 'ai:' and a member id for that person's AI
  setTo: (id: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({}); // one for the main chat ('') and one per thread
  const [thinking, setThinking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const threadsOn = usePref('reactions');
  const pollsOn = usePref('polls');
  const profilesOn = usePref('profiles');
  const chat = props.state?.chat ?? [];
  const {main, replies} = threadsOn ? threadsOf(chat) : {main: chat, replies: new Map<string, typeof chat>()};
  const root = threadsOn && openThread ? main.find(c => c.id === openThread) : undefined;
  const polls = pollsOn ? (props.state?.polls ?? []) : [];
  // The main chat, with votes in between by when they were started.
  type Row = {message: ChatMessage; poll?: undefined} | {poll: Poll; message?: undefined};
  const rows: Row[] = [...main.map(message => ({message})), ...polls.map(poll => ({poll}))];
  const timeline = rows.sort((a, b) => (a.message ?? a.poll).at - (b.message ?? b.poll).at);
  const shown: Row[] = root ? [root, ...(replies.get(root.id) ?? [])].map(message => ({message})) : timeline.slice(-limit);
  const draftKey = root?.id ?? '';
  const draft = drafts[draftKey] ?? '';
  const setDraft = (text: string) => setDrafts(d => ({...d, [draftKey]: text}));
  const name = (id: string) => (id === props.myId ? 'You' : (props.state?.members.find(m => m.id === id)?.name ?? id));
  const quoteTo = useRef(setDraft);
  quoteTo.current = q => setDraft(`${draft.trim() ? `${draft.trimEnd()}\n` : ''}${q}`);
  useEffect(() => onQuote(q => quoteTo.current(q)), []);
  const secret = looksSecret(draft);
  const privateTo = root?.to ? (root.by === props.myId ? root.to : root.by) : undefined;

  const scroller = useRef<HTMLElement | null>(null);
  const last = shown.at(-1);
  const newest = last?.message?.id ?? last?.poll?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [newest, root?.id]);
  // Someone reading the end stays there when a line grows (a status, a reaction, a vote).
  const atEnd = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  });

  // Asked to show one message or vote: open its thread or load far enough back, then scroll to it.
  const jump = useJump();
  useEffect(() => {
    if (jump?.kind !== 'chat' && jump?.kind !== 'poll') return;
    atEnd.current = false;
    const thread = jump.kind === 'chat' && threadsOn ? chat.find(c => c.id === jump.id)?.thread : undefined;
    const inThread = thread && main.some(c => c.id === thread);
    setOpenThread(inThread ? thread : null);
    if (inThread) return;
    const at = timeline.findIndex(t => (t.message ?? t.poll).id === jump.id);
    if (at >= 0) setLimit(l => Math.max(l, timeline.length - at));
  }, [jump]);
  const where = `${root?.id ?? ''} ${shown.length}`;
  const markedChat = useMarked('chat', where);
  const markedPoll = useMarked('poll', where);

  // An AI picked under "To" works like writing "@Ben's AI" or "@ai" yourself; the room can read it.
  const others = (props.state?.members ?? []).filter(m => m.id !== props.myId && !m.hasLeft);
  // A thread with an AI in it goes on with that AI, until you choose to write to the people only.
  const inThread = root ? [root, ...(replies.get(root.id) ?? [])] : [];
  const lastAi = inThread.findLast(c => c.ai || c.forAi);
  const threadAi = lastAi ? (lastAi.ai && lastAi.by !== props.myId ? lastAi.by : (lastAi.forAi ?? lastAi.by)) : null;
  const canAsk = !!threadAi && (threadAi === props.myId || (others.some(m => m.id === threadAi) && (!privateTo || privateTo === threadAi)));
  const [peopleOnly, setPeopleOnly] = useState<string | null>(null); // the thread it was chosen for
  const aiOf = root ? (canAsk && peopleOnly !== root.id ? threadAi : null) : props.to.startsWith('ai:') ? props.to.slice(3) : null;
  const toPerson = aiOf ? '' : props.to;

  const post = async () => {
    const typed = draft.trim();
    const text = typed && aiOf === props.myId && !/^@ai\b/i.test(typed) && !forTeammatesAi(typed, props.state?.members ?? [], props.myId) ? `@ai ${typed}` : typed;
    // In a thread the relay decides who sees the reply: the same people who see its first message.
    const place = root ? {thread: root.id} : toPerson ? {to: toPerson} : {};
    if (!text) return;
    // "@Ben's AI ..." goes to Ben's AI, if Ben lets it.
    const picked = aiOf && aiOf !== props.myId && !/^@ai\b/i.test(text) ? {id: aiOf, name: name(aiOf), text} : null;
    const theirs = forTeammatesAi(text, props.state?.members ?? [], props.myId) ?? picked;
    if (thinking && /^@ai\b/i.test(text)) return setAiError('Your AI is still answering the last question.');
    if (theirs && !theirs.text) return setAiError(`Write what ${theirs.name}'s AI should do or answer.`);
    if (theirs && privateTo && privateTo !== theirs.id) return setAiError(`${theirs.name} can't read this private conversation, so their AI can't either.`);
    if (!props.send(theirs ? {type: 'chat', text: theirs.text, forAi: theirs.id, ...place} : {type: 'chat', text, ...place})) return;
    setDraft('');
    setAiError(null);
    const q = text.match(/^@ai\b[\s,:]*(.*)$/is);
    if (!q) return;
    // "@ai ...": your own AI answers from what the room knows, and its answer goes in the chat.
    const earlier = root ? earlierInThread(chat, {thread: root.id}, name) : '';
    setThinking(true);
    const r = await window.crewsync.askAi(earlier ? `${q[1] || text}\n\n(Earlier in this thread, for context only: ${earlier})` : q[1] || text);
    setThinking(false);
    if (r.ok && r.text) props.send({type: 'chat', text: r.text, ai: true, ...place});
    else setAiError(r.error ?? 'Your AI could not answer');
  };

  if (!props.state) return <Text color="secondary">Join or create a room to chat with your crew.</Text>;
  const newestBy = new Map(shown.flatMap(t => (t.message && !t.message.ai ? [[t.message.by, t.message.id] as const] : [])));
  const row = {state: props.state, myId: props.myId, name, canSend: props.canSend, send: props.send};
  const pinned = new Set((props.state.pins ?? []).map(p => p.id));
  return (
    <VStack gap={3} height="100%">
      {root && (
        <VStack gap={2}>
          <HStack gap={2} vAlign="center">
            <Heading level={4} accessibilityLevel={3}>
              Thread
            </Heading>
            <StackItem size="fill" />
            <Button label="Back to the chat" size="sm" onClick={() => setOpenThread(null)} />
          </HStack>
          <Divider />
        </VStack>
      )}
      {!root && pollsOn && <PinnedStrip {...row} />}
      <StackItem
        size="fill"
        ref={scroller}
        onScroll={e => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
        style={{overflow: 'auto', minHeight: 0}}
      >
        {timeline.length === 0 ? (
          <EmptyState title="No messages yet" description="Write the first one below. Messages wait for people who are away, and starting one with @ai has your own AI answer it." />
        ) : (
          <VStack gap={2}>
            {!root && timeline.length > limit && (
              <HStack hAlign="center">
                <Button label="Show earlier messages" size="sm" variant="ghost" onClick={() => setLimit(l => l + PAGE)} />
              </HStack>
            )}
            <List density="compact">
              {shown.map(({message: c, poll}) =>
                poll ? (
                  <PollRow key={poll.id} poll={poll} {...row} isMarked={markedPoll === poll.id} />
                ) : (
                  <ChatMessageRow
                    key={c.id}
                    message={c}
                    {...row}
                    members={props.state!.members}
                    status={profilesOn && newestBy.get(c.by) === c.id ? props.state!.members.find(m => m.id === c.by)?.status : undefined}
                    isPinned={pinned.has(c.id)}
                    isMarked={markedChat === c.id}
                    {...(root ? {} : {replies: replies.get(c.id), onOpenThread: threadsOn ? () => setOpenThread(c.id) : undefined})}
                  />
                ),
              )}
            </List>
          </VStack>
        )}
      </StackItem>
      {thinking && <Text color="secondary">Your AI is answering…</Text>}
      {(aiError || props.lastError) && <Text color="secondary">{aiError ?? props.lastError}</Text>}
      {!(root ? privateTo : toPerson) && <BridgeNote state={props.state} />}
      {root ? (
        <VStack gap={2}>
          {canAsk && (
            <Selector
              label="To"
              value={aiOf ? 'ai' : 'people'}
              onChange={v => setPeopleOnly(v === 'people' ? root.id : null)}
              options={[
                {value: 'ai', label: threadAi === props.myId ? 'Your AI' : `${name(threadAi!)}'s AI`, description: 'It gets the last messages of this thread too'},
                {value: 'people', label: 'Only the people here'},
              ]}
            />
          )}
          <Text type="supporting" color="secondary">
            {privateTo ? `Only you and ${name(privateTo)} see this thread.` : 'Everyone in the room can read this thread.'}
          </Text>
        </VStack>
      ) : (
        <Selector
          label="To"
          value={props.to}
          onChange={v => props.setTo(v ?? '')}
          options={[
            {value: '', label: 'Everyone in the room'},
            ...others.map(m => ({value: m.id, label: `${m.name} (private)`, description: ['Only you and they see it', systemName(m.system)].filter(Boolean).join(' · ')})),
            {
              type: 'section' as const,
              title: 'AIs, the room can read it',
              options: [
                ...(props.myId ? [{value: `ai:${props.myId}`, label: 'Your AI', description: 'Answers here in the chat'}] : []),
                ...others.map(m => ({value: `ai:${m.id}`, label: `${m.name}'s AI`, description: `Runs on their laptop, if ${m.name} allows it`})),
              ],
            },
          ]}
        />
      )}
      <MentionPicker draft={draft} setDraft={setDraft} members={props.state.members} myId={props.myId} withAi />
      {/* Enter sends, like in every chat; Shift and Enter starts a new line. */}
      <div
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (props.canSend && draft.trim() && !secret) void post();
        }}
      >
      <TextArea
        label={root ? 'Reply in this thread' : 'Message the room'}
        isLabelHidden
        value={draft}
        onChange={setDraft}
        rows={2}
        placeholder={root && !aiOf ? 'Reply in this thread' : aiOf ? `Ask ${aiOf === props.myId ? 'your' : `${name(aiOf)}'s`} AI` : "Message the room. @ai asks your AI, @name's AI asks theirs."}
        status={secret ? {type: 'error', message: `This looks like ${secret}. Chat is shared, so leave it out.`} : undefined}
      />
      </div>
      <HStack gap={2}>
        <Button label={root ? 'Reply' : 'Send'} variant="primary" size="sm" isDisabled={!props.canSend || !draft.trim() || !!secret} onClick={() => void post()} />
        {/* From a private thread, a picture goes to the same person as the thread, never to the room. */}
        <PictureButton state={props.state} myId={props.myId} canSend={props.canSend} send={props.send} to={root ? (privateTo ?? '') : toPerson} thread={root?.id} />
        <FileButton state={props.state} canSend={props.canSend} send={props.send} to={root ? (privateTo ?? '') : toPerson} thread={root?.id} />
        {!root && pollsOn && <StartVoteButton canSend={props.canSend} send={props.send} />}
      </HStack>
    </VStack>
  );
}
