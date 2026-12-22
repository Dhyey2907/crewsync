// The room chat: everyone's messages, private ones, threads, and "@ai" for your own AI.
import {useEffect, useRef, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {List} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {Selector} from '@astryxdesign/core/Selector';
import {looksSecret, threadsOf, type ClientMessage, type RoomState} from '@crewsync/shared';
import ChatMessageRow from './ChatMessageRow';
import {usePref} from './chatPrefs';

const PAGE = 60;

export function ChatPanel(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
  to: string; // '' for everyone, or a member id for a private message
  setTo: (id: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({}); // one for the main chat ('') and one per thread
  const [thinking, setThinking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const threadsOn = usePref('reactions');
  const chat = props.state?.chat ?? [];
  const {main, replies} = threadsOn ? threadsOf(chat) : {main: chat, replies: new Map<string, typeof chat>()};
  const root = threadsOn && openThread ? main.find(c => c.id === openThread) : undefined;
  const shown = root ? [root, ...(replies.get(root.id) ?? [])] : main.slice(-limit);
  const draftKey = root?.id ?? '';
  const draft = drafts[draftKey] ?? '';
  const setDraft = (text: string) => setDrafts(d => ({...d, [draftKey]: text}));
  const name = (id: string) => (id === props.myId ? 'You' : (props.state?.members.find(m => m.id === id)?.name ?? id));
  const secret = looksSecret(draft);
  const privateTo = root?.to ? (root.by === props.myId ? root.to : root.by) : undefined;

  const scroller = useRef<HTMLElement | null>(null);
  const newest = shown.at(-1)?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [newest, root?.id]);

  const post = async () => {
    const text = draft.trim();
    // In a thread the relay decides who sees the reply: the same people who see its first message.
    const place = root ? {thread: root.id} : props.to ? {to: props.to} : {};
    if (!text || !props.send({type: 'chat', text, ...place})) return;
    setDraft('');
    setAiError(null);
    const q = text.match(/^@ai\b[\s,:]*(.*)$/is);
    if (!q) return;
    // "@ai ...": your own AI answers from what the room knows, and its answer goes in the chat.
    setThinking(true);
    const r = await window.crewsync.askAi(q[1] || text);
    setThinking(false);
    if (r.ok && r.text) props.send({type: 'chat', text: r.text, ai: true, ...place});
    else setAiError(r.error ?? 'Your AI could not answer');
  };

  if (!props.state) return <Text color="secondary">Join or create a room to chat with your crew.</Text>;
  const row = {myId: props.myId, name, canSend: props.canSend, send: props.send};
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
      <StackItem size="fill" ref={scroller} style={{overflow: 'auto', minHeight: 0}}>
        {chat.length === 0 ? (
          <Text color="secondary">No messages yet. Messages wait for people who are away, and starting one with @ai has your own AI answer it.</Text>
        ) : (
          <VStack gap={2}>
            {!root && main.length > limit && (
              <HStack hAlign="center">
                <Button label="Show earlier messages" size="sm" variant="ghost" onClick={() => setLimit(l => l + PAGE)} />
              </HStack>
            )}
            <List density="compact">
              {shown.map(c => (
                <ChatMessageRow key={c.id} message={c} {...row} {...(root ? {} : {replies: replies.get(c.id), onOpenThread: threadsOn ? () => setOpenThread(c.id) : undefined})} />
              ))}
            </List>
          </VStack>
        )}
      </StackItem>
      {thinking && <Text color="secondary">Your AI is answering…</Text>}
      {(aiError || props.lastError) && <Text color="secondary">{aiError ?? props.lastError}</Text>}
      {root ? (
        <Text type="supporting" color="secondary">
          {privateTo ? `Only you and ${name(privateTo)} see this thread.` : 'Everyone in the room can read this thread.'}
        </Text>
      ) : (
        <Selector
          label="To"
          value={props.to}
          onChange={v => props.setTo(v ?? '')}
          options={[
            {value: '', label: 'Everyone in the room'},
            ...props.state.members
              .filter(m => m.id !== props.myId && !m.hasLeft)
              .map(m => ({value: m.id, label: `${m.name} (private)`, description: 'Only you and they see it'})),
          ]}
        />
      )}
      <TextArea
        label={root ? 'Reply in this thread' : 'Message the room'}
        isLabelHidden
        value={draft}
        onChange={setDraft}
        rows={2}
        placeholder={root ? 'Reply in this thread' : 'Message the room. Start with @ai to ask your AI.'}
        status={secret ? {type: 'error', message: `This looks like ${secret}. Chat is shared, so leave it out.`} : undefined}
      />
      <HStack gap={2}>
        <Button label={root ? 'Reply' : 'Send'} variant="primary" size="sm" isDisabled={!props.canSend || !draft.trim() || !!secret || thinking} onClick={() => void post()} />
      </HStack>
    </VStack>
  );
}
