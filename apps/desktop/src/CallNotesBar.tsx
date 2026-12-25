// Notes of a call: asking everyone, the line that says they are being taken, and what to do with them afterwards.
import {useEffect, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Selector} from '@astryxdesign/core/Selector';
import {Heading, Text} from '@astryxdesign/core/Text';
import {looksSecret, type ClientMessage} from '@crewsync/shared';
import type {CallSummary} from '../electron/speech';
import type {Call, CallView} from './call';
import {CallNotes, notesText, type NotesView} from './callNotes';
import {language, LANGUAGES, listen, restEngine, setLanguage} from './listen';
import {useLaptopSettings} from './Look';

export function useCallNotes(call: Call | null, view: CallView | null) {
  const [settings] = useLaptopSettings();
  const isOn = settings?.callNotes !== false;
  const [notes, setNotes] = useState<NotesView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false); // is the speech engine here?
  const own = useRef<CallNotes | null>(null);
  const checkReady = () => void window.crewsync.calls.speechReady().then(setIsReady);
  useEffect(checkReady, []);
  useEffect(() => {
    if (!call || !isOn) return;
    const n = new CallNotes((m, to) => call.tell(JSON.stringify(m), to), setNotes);
    own.current = n;
    setNotes(n.view);
    call.onText = (from, text) => n.got(from, text);
    call.onReached = id => n.reached(id);
    return () => {
      n.stop();
      own.current = null;
      call.onText = call.onReached = null;
      setNotes(null);
    };
  }, [call, isOn]);
  const isIn = !!view?.isIn;
  const others = (view?.others ?? []).join();
  useEffect(() => {
    if (!isIn) own.current?.left();
    else own.current?.people(others ? others.split(',') : []);
  }, [isIn, others, notes === null]);
  const running = !!notes?.isRunning;
  const hasMic = isIn && !view?.noMic;
  useEffect(() => {
    if (!running || !hasMic || !isReady || !call?.microphone) return;
    return listen(call.microphone, t => own.current?.heard(t), setProblem);
  }, [running, hasMic, isReady, call, view?.links]);
  useEffect(() => {
    if (!isIn) restEngine();
  }, [isIn]);
  return {view: notes, own: own.current, isReady, checkReady, problem};
}
export type UsingNotes = ReturnType<typeof useCallNotes>;
type Name = (id: string) => string;

/** In the row of call buttons. */
export function NotesButton({use}: {use: UsingNotes}) {
  const [isOpen, setIsOpen] = useState(false);
  const v = use.view;
  if (!v || !use.own) return null;
  if (v.wants) return <Button label={v.isRunning ? 'Stop the notes' : 'Cancel the notes'} size="sm" onClick={() => use.own!.stop()} />;
  if (v.askedBy.length) return null; // the line below asks
  return (
    <>
      <Button label="Take notes…" size="sm" onClick={() => setIsOpen(true)} />
      <Agree isOpen={isOpen} onClose={() => setIsOpen(false)} use={use} title="Take notes of this call?" yes="Ask everyone" />
    </>
  );
}

/** Gets the speech engine, once, when this laptop does not have it. */
export function EngineDownload({about, onReady}: {about: string; onReady: () => void}) {
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const get = async () => {
    setError(null);
    setPercent(0);
    const off = window.crewsync.calls.onSpeechProgress(setPercent);
    const r = await window.crewsync.calls.getSpeech();
    off();
    setPercent(null);
    if (!r.ok) setError(r.error ?? 'The download did not work');
    onReady();
  };
  return (
    <VStack gap={2}>
      <Text color="secondary">{error ?? about}</Text>
      <HStack>
        <Button label={percent === null ? 'Download it' : `Downloading ${percent}%`} size="sm" isDisabled={percent !== null} onClick={() => void get()} />
      </HStack>
    </VStack>
  );
}

function Agree({isOpen, onClose, use, title, yes}: {isOpen: boolean; onClose: () => void; use: UsingNotes; title: string; yes: string}) {
  const [lang, setLang] = useState(language);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (isOpen) use.checkReady();
  }, [isOpen]);
  const get = async () => {
    setError(null);
    setPercent(0);
    const off = window.crewsync.calls.onSpeechProgress(setPercent);
    const r = await window.crewsync.calls.getSpeech();
    off();
    setPercent(null);
    if (!r.ok) setError(r.error ?? 'The download did not work');
    use.checkReady();
  };
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={520} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>{title}</Heading>
        <Text>Your laptop writes down what you say, and theirs what they say. The words go straight between the laptops in the call and are kept there. The sound is not recorded and not sent anywhere else.</Text>
        <Text>It only runs while everyone in the call agrees. Anyone can stop it for all, at any time.</Text>
        <Selector label="I speak" value={lang} onChange={l => (setLang(l), setLanguage(l))} options={LANGUAGES.map(l => ({value: l, label: l[0].toUpperCase() + l.slice(1)}))} />
        {!use.isReady && (
          <VStack gap={2}>
            <Text color="secondary">{error ?? 'To write down your words, this laptop needs a free speech engine (Whisper, 80 MB, from Hugging Face), once. Without it, only what the others say is in your notes.'}</Text>
            <HStack>
              <Button label={percent === null ? 'Download it' : `Downloading ${percent}%`} size="sm" isDisabled={percent !== null} onClick={() => void get()} />
            </HStack>
          </VStack>
        )}
        <HStack gap={2}>
          <Button label={yes} variant="primary" isDisabled={percent !== null} onClick={() => (onClose(), use.own?.want())} />
          <Button label="Not now" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** Below the call: who asks, that notes are being taken, and the notes once they stopped. */
export function NotesLine({use, isIn, name, canSend, send}: {use: UsingNotes; isIn: boolean; name: Name; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [isAgreeing, setIsAgreeing] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const v = use.view;
  const own = use.own;
  const text = v ? notesText(v.lines, id => (id ? name(id) : 'Me')) : '';
  const hasNotes = !!v?.id && v.lines.length > 0;
  useEffect(() => {
    if (hasNotes) void window.crewsync.calls.keepNotes(v!.id!, `# Call, ${v!.id!.slice(0, 10)}\n\n${text}\n`);
  }, [text, hasNotes]);
  if (!v || !own) return null;
  const asks = isIn && !v.wants && v.askedBy.length > 0;
  const says = v.isRunning
    ? `Notes are being taken. Everyone agreed.${use.isReady ? '' : ' Your own words are not in them: the speech engine is missing.'}`
    : v.wants
      ? v.waitingFor.length
        ? `Notes start when ${v.waitingFor.map(name).join(' and ')} ${v.waitingFor.length === 1 ? 'agrees' : 'agree'}.`
        : 'Notes start when someone else is in the call.'
      : v.stoppedBy
        ? `${name(v.stoppedBy)} said no to notes${hasNotes ? ' from here on' : ''}.`
        : null;
  if (!asks && !says && !hasNotes) return null;
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <Text type="supporting" color="secondary">
            {asks ? `${v.askedBy.map(name).join(' and ')} would like to write down this call.` : (use.problem ?? says ?? 'Notes of your call are ready. Only you and the others who were in it have them.')}
          </Text>
        </StackItem>
        {asks && <Button label="Look and agree…" size="sm" variant="primary" onClick={() => setIsAgreeing(true)} />}
        {asks && <Button label="No notes" size="sm" onClick={() => own.stop()} />}
        {hasNotes && <Button label={`Open the notes (${v.lines.length})`} size="sm" variant="ghost" onClick={() => setIsOpen(true)} />}
      </HStack>
      <Agree isOpen={isAgreeing} onClose={() => setIsAgreeing(false)} use={use} title={`${v.askedBy.map(name).join(' and ')} would like to take notes`} yes="I agree" />
      {isOpen && v.id && <Notes view={v} text={text} name={name} canSend={canSend} send={send} onClose={() => setIsOpen(false)} onForget={() => (void window.crewsync.calls.keepNotes(v.id!, null), own.forget(), setIsOpen(false))} />}
    </VStack>
  );
}

type Found = {kind: 'decision' | 'task'; text: string};
const asList = (s: CallSummary): Found[] => [...s.decisions.map(d => ({kind: 'decision' as const, text: d})), ...s.tasks.map(t => ({kind: 'task' as const, text: t.who ? `${t.title} (${t.who})` : t.title}))];

function Notes({view, text, name, canSend, send, onClose, onForget}: {view: NotesView; text: string; name: Name; canSend: boolean; send: (m: ClientMessage) => boolean; onClose: () => void; onForget: () => void}) {
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const look = async () => {
    setIsBusy(true);
    setNote(null);
    const r = await window.crewsync.calls.summary(text);
    setIsBusy(false);
    if (!r.ok || !r.summary) return setNote(r.error ?? 'Your AI could not be reached');
    const all = asList(r.summary);
    setFound(all);
    setPicked(all.map((_, i) => i));
    if (!all.length) setNote('Your AI found no decisions or tasks in it.');
  };
  const add = () => {
    const some = found!.filter((f, i) => picked.includes(i) && !looksSecret(f.text));
    const sent = some.filter(f => send(f.kind === 'decision' ? {type: 'add_note', kind: 'decision', text: f.text} : {type: 'board_add', kind: 'task', title: f.text.slice(0, 200)})).length;
    setNote(sent === picked.length ? 'Added for everyone. The others in the call don\'t need to do it again.' : `${sent} of ${picked.length} were added.`);
    setFound(null);
  };
  return (
    <Dialog isOpen onOpenChange={o => !o && onClose()} width={680} padding={6}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={3}>Notes of the call</Heading>
          <Text type="supporting" color="secondary">{`On this laptop, in .crewsync/calls/${view.id}.md. The speech engine gets some words wrong.`}</Text>
        </VStack>
        {found?.length ? (
          <VStack gap={2} style={{maxHeight: '45vh', overflowY: 'auto'}}>
            {found.map((f, i) => (
              <CheckboxInput key={i} label={f.text} description={f.kind === 'decision' ? 'Decision, for the shared notes' : 'Task, for the board'} value={picked.includes(i)} onChange={on => setPicked(p => (on ? [...p, i] : p.filter(x => x !== i)))} />
            ))}
          </VStack>
        ) : (
          <VStack gap={2} style={{maxHeight: '45vh', overflowY: 'auto'}}>
            {view.lines.map((l, i) => (
              <Text key={i}>
                <Text weight="semibold">{l.who ? name(l.who) : 'You'}</Text>
                {`: ${l.text}`}
              </Text>
            ))}
          </VStack>
        )}
        {note && <Text color="secondary">{note}</Text>}
        <HStack gap={2} wrap="wrap">
          {found?.length ? (
            <Button label="Add to the room" variant="primary" isDisabled={!canSend || !picked.length} onClick={add} />
          ) : (
            <Button label={isBusy ? 'Your AI is reading…' : 'Find decisions and tasks'} tooltip="Your own AI reads the notes, on your plan" variant="primary" isDisabled={isBusy} onClick={() => void look()} />
          )}
          <Button label="Delete the notes" variant="ghost" onClick={onForget} />
          <StackItem size="fill" />
          <Button label="Close" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
