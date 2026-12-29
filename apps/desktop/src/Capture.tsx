// Quick capture: the small window behind the shortcut, its settings, and what happens when something arrives.
import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {TextArea} from '@astryxdesign/core/TextArea';
import {pictureText, type ClientMessage} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import type {CaptureState} from '../electron/capture';
import {CAPTURE_TEXT} from '../electron/capture-note';
import {CAPTURE_KEYS} from '../electron/laptop-settings';
import {useLaptopSettings} from './Look';
import {picturesOn} from './Pictures';

const drag = {WebkitAppRegion: 'drag'} as CSSProperties;
const LAST = 'crewsync.capture.last';
type Last = {key?: string; to?: 'chat' | 'board'};
const last = (): Last => JSON.parse(localStorage.getItem(LAST) ?? '{}') as Last;
const isMac = navigator.userAgent.includes('Mac');
const keyName = (k: string) => k.replace('CommandOrControl', isMac ? 'Cmd' : 'Ctrl').replace('Alt', isMac ? 'Option' : 'Alt').replaceAll('+', ' + ');

export function CaptureWindow() {
  const [projects, setProjects] = useState<Array<{key: string; name: string}> | null>(null);
  const [key, setKey] = useState('');
  const [to, setTo] = useState<'chat' | 'board'>(last().to ?? 'chat');
  const [text, setText] = useState('');
  const [picture, setPicture] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [isSent, setIsSent] = useState(false);
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    void window.crewsync.capture.projects().then(all => {
      setProjects(all);
      setKey(all.find(p => p.key === last().key)?.key ?? all[0]?.key ?? '');
    });
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => window.crewsync.capture.height(el.scrollHeight + 2));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const secret = looksSecret(text);
  const canSend = !!key && !isSent && !secret && (!!text.trim() || !!picture);
  const send = async () => {
    if (!canSend) return;
    setIsSent(true);
    localStorage.setItem(LAST, JSON.stringify({key, to}));
    const r = await window.crewsync.capture.send(key, {to, text, picture});
    setNote(r.ok ? 'Sent' : (r.error ?? 'It could not be sent'));
    if (!r.ok) setIsSent(false);
  };
  const now = useRef(send);
  now.current = send;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.crewsync.capture.close();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void now.current();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  const take = async (from: 'screen' | 'clipboard') => {
    const src = from === 'screen' ? await window.crewsync.capture.screen() : await window.crewsync.pictures.take('clipboard');
    if (src) setPicture(src);
    setNote(src ? null : from === 'screen' ? 'The screen could not be read' : 'There is no picture on the clipboard');
  };
  return (
    <StackItem style={{height: '100vh', overflow: 'auto', background: 'var(--color-background-body)', border: '1px solid var(--color-border-emphasized)', boxSizing: 'border-box'}}>
      <VStack ref={box} gap={3} padding={4}>
        <HStack vAlign="center" style={drag}>
          <Heading level={5} accessibilityLevel={1}>Quick capture</Heading>
        </HStack>
        {projects && !projects.length ? (
          <Text color="secondary">None of your open projects is in a room. Join or make a room first.</Text>
        ) : (
          <>
            <TextArea label="What's on your mind?" isLabelHidden placeholder="A thought for your crew" rows={3} hasAutoFocus value={text} onChange={v => setText(v.slice(0, CAPTURE_TEXT))} />
            {secret && <Text type="supporting">{`This looks like it contains ${secret}. Leave it out.`}</Text>}
            {picture && (
              <VStack gap={1}>
                <img src={picture} alt="The picture that goes along" style={{maxWidth: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 'var(--radius-inner)', border: '1px solid var(--color-border)'}} />
                <Text type="supporting" color="secondary">Everyone in the room sees this. Look whether something private is on it.</Text>
              </VStack>
            )}
            <HStack gap={2}>
              <Button label={picture ? 'Take it again' : 'Add my screen'} size="sm" onClick={() => void take('screen')} />
              {picture ? <Button label="Leave the picture out" size="sm" variant="ghost" onClick={() => setPicture(null)} /> : <Button label="Paste a picture" size="sm" variant="ghost" onClick={() => void take('clipboard')} />}
            </HStack>
            <HStack gap={2}>
              {(projects?.length ?? 0) > 1 && (
                <StackItem size="fill">
                  <Selector label="Project" size="sm" value={key} onChange={v => v && setKey(v)} options={projects!.map(p => ({value: p.key, label: p.name}))} />
                </StackItem>
              )}
              <StackItem size="fill">
                <Selector label="Where" size="sm" value={to} onChange={v => v && setTo(v as 'chat' | 'board')} options={[{value: 'chat', label: 'Room chat'}, {value: 'board', label: 'Board, as a task'}]} />
              </StackItem>
            </HStack>
          </>
        )}
        <HStack gap={2} vAlign="center">
          <Button label="Send" size="sm" variant="primary" isDisabled={!canSend} onClick={() => void send()} />
          <Button label="Cancel" size="sm" variant="ghost" onClick={() => window.crewsync.capture.close()} />
          {note && <Text type="supporting" color="secondary">{note}</Text>}
        </HStack>
      </VStack>
    </StackItem>
  );
}

export function CaptureSettings() {
  const [s, change] = useLaptopSettings();
  const [state, setState] = useState<CaptureState | null>(null);
  useEffect(() => {
    const look = () => void window.crewsync.capture.state().then(setState);
    look();
    return window.crewsync.capture.onState(look);
  }, [s?.captureKeys, s?.quickCapture]);
  if (!s) return null;
  return (
    <VStack gap={3}>
      <Switch label="Quick capture" description="Keys that work anywhere on this laptop open a small window to drop a thought or a picture of your screen in the room. Works while CrewSync is open, also from the tray." value={s.quickCapture} onChange={v => change({quickCapture: v})} />
      {s.quickCapture && (
        <Selector label="Keys" description={state?.error ?? undefined} value={s.captureKeys} onChange={v => v && change({captureKeys: v})} options={CAPTURE_KEYS.map(k => ({value: k, label: keyName(k)}))} />
      )}
      {s.quickCapture && (
        <HStack>
          <Button label="Open it now" size="sm" onClick={() => window.crewsync.capture.open()} />
        </HStack>
      )}
    </VStack>
  );
}

// ---- arriving in the project ----

type Waiting = {to: 'chat' | 'board'; text: string; picture?: string};
/** Sends what was captured, now or as soon as the room is back. */
export function useCaptures(roomId: string | undefined, canSend: boolean, send: (m: ClientMessage) => boolean, say: (t: string) => void) {
  const place = `crewsync.capture.waiting.${roomId}`;
  const [n, look] = useState(0);
  const now = useRef({place, roomId, canSend, say});
  now.current = {place, roomId, canSend, say};
  useEffect(
    () =>
      window.crewsync.capture.onCaptured(c => {
        void (async () => {
          const {place, roomId, canSend, say} = now.current;
          if (!roomId) return say('Something you captured was not sent: this project is not in a room.');
          let picture: string | undefined;
          if (c.picture && picturesOn()) {
            const r = await window.crewsync.pictures.keep(c.picture.buffer);
            if (r.ok) picture = r.id;
            else say(r.error);
          } else if (c.picture) say('The picture was left out: pictures are switched off for this project.');
          if (!c.text && !picture) return;
          localStorage.setItem(place, JSON.stringify([...waiting(place), {to: c.to, text: c.text, ...(picture ? {picture} : {})}].slice(-20)));
          if (!canSend) say('Captured. It goes out as soon as the room can be reached.');
          look(x => x + 1);
        })();
      }),
    [],
  );
  useEffect(() => {
    if (!canSend || !roomId) return;
    const all = waiting(place);
    while (all.length && messagesFor(all[0]).every(m => send(m))) {
      all.shift();
      localStorage.setItem(place, JSON.stringify(all));
    }
  }, [n, canSend, place]);
}
const waiting = (place: string) => JSON.parse(localStorage.getItem(place) ?? '[]') as Waiting[];
export function messagesFor(c: Waiting): ClientMessage[] {
  const chat = (text: string): ClientMessage => ({type: 'chat', text: c.picture ? pictureText(c.picture, text) : text});
  if (c.to === 'chat') return [chat(c.text)];
  const [first, ...rest] = c.text.trim().split('\n');
  const title = (first || 'Look at this picture').slice(0, 110);
  const detail = [first.length > 110 ? first : '', ...rest, c.picture ? 'The picture is in the chat.' : ''].filter(Boolean).join('\n').slice(0, 1500);
  return [{type: 'board_add', kind: 'task', title, ...(detail ? {detail} : {})}, ...(c.picture ? [chat(`For the task "${title}"`)] : [])];
}
