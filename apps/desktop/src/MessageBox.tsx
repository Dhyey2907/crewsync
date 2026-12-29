// The box under your AI's terminal. To your own AI it types into the terminal, like you would; to a teammate, their
// AI or everyone it goes through the room chat. It never answers a question your AI is asking: that stays in the terminal.
import {useRef, useState} from 'react';
import {ChatComposer} from '@astryxdesign/core/Chat';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Switch} from '@astryxdesign/core/Switch';
import {systemName, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {Text} from '@astryxdesign/core/Text';
import {useLaptopSettings} from './Look';
import FloatingTray, {FloatButton} from './FloatingTray';
import {aiProgress} from './aiTalk';
import {Button} from '@astryxdesign/core/Button';
import {goTo} from './jump';
import TalkButton from './Talk';
import {PictureButton} from './Pictures';

const MINE = 'mine';

export default function MessageBox(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  say: (text: string) => void;
  /** The terminal your AI runs in. */
  terminal: string;
  /** A tray over every page instead of the box under the terminal. */
  isFloating: boolean;
  onFloat: (on: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const [to, setTo] = useState(MINE);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [askedAt, setAskedAt] = useState<string | null>(null); // the newest message there was when an AI was asked from here
  const [laptop] = useLaptopSettings();
  const [before, setBefore] = useState<{mine: string; theirs: string} | null>(null); // your words, while the clearer ones are in the box
  const [isClearing, setIsClearing] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const others = (props.state?.members ?? []).filter(m => m.id !== props.myId && !m.hasLeft);
  // Someone who left can't be the one it goes to.
  const target = to === MINE || to === 'all' || others.some(m => to === m.id || to === `ai:${m.id}`) ? to : MINE;
  const ai = props.state?.members.find(m => m.id === props.myId)?.ai?.state;
  const isWorking = ai === 'thinking' || ai === 'working';
  const secret = target === MINE ? null : looksSecret(draft);
  const nameOf = (id: string) => others.find(m => m.id === id)?.name ?? id;

  // What became of the last thing you asked a teammate's AI from here, and its answer once it comes.
  const chat = props.state?.chat ?? [];
  const asked = askedAt === null ? undefined : chat.slice(chat.findIndex(c => c.id === askedAt) + 1).findLast(c => c.by === props.myId && c.forAi && !c.ai);
  const answer = asked && chat.findLast(c => c.thread === (asked.thread ?? asked.id) && c.by === asked.forAi && c.ai);

  // The tray floats over pages where the line above the terminal is out of sight, so it says it itself.
  const say = (text: string) => {
    setNote(text);
    props.say(text);
  };
  const title = ai === 'waiting' ? 'Your AI is waiting for you' : isWorking ? 'Your AI is working' : 'Message';

  const clearer = async () => {
    const mine = draft;
    setError(null);
    setIsClearing(true);
    const r = await window.crewsync.clearer(mine);
    setIsClearing(false);
    if (!r.ok || !r.text) return setError(r.error ?? 'Your AI gave no answer');
    if (draftRef.current !== mine) return setNote('You went on typing, so your words stayed as they are.');
    setBefore({mine, theirs: r.text});
    setDraft(r.text);
  };

  const submit = async (value: string) => {
    const text = value.trim();
    if (!text || secret || isTyping) return;
    setError(null);
    setNote(null);
    setBefore(null);
    if (target === MINE) {
      setIsTyping(true);
      setDraft('');
      const r = await window.crewsync.feedAi(props.terminal, text);
      setIsTyping(false);
      if (r.ok) return void (r.note ? say(r.note) : setNote('Typed into your terminal.'));
      setDraft(d => d || text); // nothing is lost when it could not be typed
      return setError(r.error ?? 'Your AI did not get it');
    }
    const message: ClientMessage = target === 'all' ? {type: 'chat', text} : target.startsWith('ai:') ? {type: 'chat', text, forAi: target.slice(3)} : {type: 'chat', text, to: target};
    if (!props.canSend || !props.send(message)) return setError('Not sent: the room is not connected.');
    setDraft('');
    setAskedAt(target.startsWith('ai:') ? (chat.at(-1)?.id ?? '') : null);
    say(target === 'all' ? 'Sent to everyone. It is in Chat.' : target.startsWith('ai:') ? `Sent to ${nameOf(target.slice(3))}'s AI. The answer comes here and in Chat.` : `Sent to ${nameOf(target)} only. It is in Chat.`);
  };

  const placeholder = target === MINE ? 'Message your AI' : target === 'all' ? 'Message everyone in the room' : target.startsWith('ai:') ? `Message ${nameOf(target.slice(3))}'s AI` : `Message ${nameOf(target)}, only they see it`;
  return (
    <FloatingTray isFloating={props.isFloating} onFloat={props.onFloat} title={title}>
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
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Selector
              label="Send to"
              isLabelHidden
              size="sm"
              value={target}
              onChange={v => setTo(v ?? MINE)}
              options={[
                {value: MINE, label: 'Your AI', description: 'Typed into your terminal'},
                ...others.map(m => ({value: `ai:${m.id}`, label: `${m.name}'s AI`, description: `${m.system ? `${systemName(m.system)}. ` : ''}The room can read it. Runs if ${m.name} allows it`})),
                ...others.map(m => ({value: m.id, label: m.name, description: 'Only you and they see it'})),
                ...(others.length ? [{value: 'all', label: 'Everyone in the room'}] : []),
              ]}
            />
            <PictureButton state={props.state} myId={props.myId} canSend={props.canSend} send={props.send} to={others.some(m => m.id === target) ? target : ''} aiFirst={target === MINE} />
            {laptop?.talkToAi && <TalkButton heard={t => setDraft(d => (d.trim() ? `${d.trimEnd()} ${t}` : t))} failed={setError} />}
            {laptop?.promptHelper && target === MINE && draft.trim().length > 15 && !before && <Button label={isClearing ? 'Rewriting' : 'Make it clearer'} size="sm" variant="ghost" isDisabled={isClearing} onClick={() => void clearer()} />}
            {before && (
              <Button
                label="Put mine back"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDraft(before.mine);
                  setBefore(null);
                }}
              />
            )}
            {!props.isFloating && <FloatButton onClick={() => props.onFloat(true)} />}
          </HStack>
        }
      />
      {asked && props.state && (
        <HStack gap={2} vAlign="center">
          <Text type="supporting" color="secondary" maxLines={2}>
            {answer ? `${nameOf(asked.forAi!)}'s AI: ${answer.text}` : `${nameOf(asked.forAi!)}'s AI: ${aiProgress(asked, props.state, nameOf(asked.forAi!))}`}
          </Text>
          <Button label="Open in Chat" size="sm" variant="ghost" onClick={() => goTo({kind: 'chat', id: (answer ?? asked).id})} />
        </HStack>
      )}
      {props.isFloating && note && !error && !asked && (
        <Text type="supporting" color="secondary">
          {note}
        </Text>
      )}
    </FloatingTray>
  );
}

export function MessageBoxSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={3}>
      <Switch label="Message box under your AI" description="Write to your AI, a teammate or their AI. Off: you type straight into the terminal." value={s.messageBox} onChange={v => change({messageBox: v})} />
      <Switch label="Float the message box" description="A small tray over every page that you can drag anywhere in the window." value={s.messageFloat} isDisabled={!s.messageBox} onChange={v => change({messageFloat: v})} />
    </VStack>
  );
}
