// The box under your AI's terminal. To your own AI it types into the terminal, like you would; to a teammate, their
// AI or everyone it goes through the room chat. It never answers a question your AI is asking: that stays in the terminal.
import {useState} from 'react';
import {ChatComposer} from '@astryxdesign/core/Chat';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Switch} from '@astryxdesign/core/Switch';
import {looksSecret, type ClientMessage, type RoomState} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

const MINE = 'mine';

export default function MessageBox(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  say: (text: string) => void;
  /** The terminal your AI runs in. */
  terminal: string;
}) {
  const [draft, setDraft] = useState('');
  const [to, setTo] = useState(MINE);
  const [error, setError] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const others = (props.state?.members ?? []).filter(m => m.id !== props.myId && !m.hasLeft);
  // Someone who left can't be the one it goes to.
  const target = to === MINE || to === 'all' || others.some(m => to === m.id || to === `ai:${m.id}`) ? to : MINE;
  const ai = props.state?.members.find(m => m.id === props.myId)?.ai?.state;
  const isWorking = ai === 'thinking' || ai === 'working';
  const secret = target === MINE ? null : looksSecret(draft);
  const nameOf = (id: string) => others.find(m => m.id === id)?.name ?? id;

  const submit = async (value: string) => {
    const text = value.trim();
    if (!text || secret || isTyping) return;
    setError(null);
    if (target === MINE) {
      setIsTyping(true);
      setDraft('');
      const r = await window.crewsync.feedAi(props.terminal, text);
      setIsTyping(false);
      if (r.ok) return void (r.note && props.say(r.note));
      setDraft(d => d || text); // nothing is lost when it could not be typed
      return setError(r.error ?? 'Your AI did not get it');
    }
    const message: ClientMessage = target === 'all' ? {type: 'chat', text} : target.startsWith('ai:') ? {type: 'chat', text, forAi: target.slice(3)} : {type: 'chat', text, to: target};
    if (!props.canSend || !props.send(message)) return setError('Not sent: the room is not connected.');
    setDraft('');
    props.say(target === 'all' ? 'Sent to everyone. It is in Chat.' : target.startsWith('ai:') ? `Sent to ${nameOf(target.slice(3))}'s AI. The answer comes in Chat.` : `Sent to ${nameOf(target)} only. It is in Chat.`);
  };

  const placeholder = target === MINE ? 'Message your AI' : target === 'all' ? 'Message everyone in the room' : target.startsWith('ai:') ? `Message ${nameOf(target.slice(3))}'s AI` : `Message ${nameOf(target)}, only they see it`;
  return (
    <ChatComposer
      value={draft}
      onChange={setDraft}
      onSubmit={v => void submit(v)}
      placeholder={placeholder}
      elevation="none"
      isStopShown={target === MINE && isWorking && !draft.trim()}
      onStop={() => window.crewsync.pty.write(props.terminal, '\x1b')}
      status={secret ? {type: 'error', message: `This looks like ${secret}. Messages are shared, so leave it out.`} : error ? {type: 'error', message: error} : undefined}
      footerActions={
        <HStack gap={2} vAlign="center">
          <Selector
            label="Send to"
            isLabelHidden
            size="sm"
            value={target}
            onChange={v => setTo(v ?? MINE)}
            options={[
              {value: MINE, label: 'Your AI', description: 'Typed into your terminal'},
              ...others.map(m => ({value: `ai:${m.id}`, label: `${m.name}'s AI`, description: `The room can read it. Runs if ${m.name} allows it`})),
              ...others.map(m => ({value: m.id, label: m.name, description: 'Only you and they see it'})),
              ...(others.length ? [{value: 'all', label: 'Everyone in the room'}] : []),
            ]}
          />
        </HStack>
      }
    />
  );
}

export function MessageBoxSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack>
      <Switch label="Message box under your AI" description="Write to your AI, a teammate or their AI. Off: you type straight into the terminal." value={s.messageBox} onChange={v => change({messageBox: v})} />
    </VStack>
  );
}
