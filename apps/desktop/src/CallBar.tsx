// The call in this room: a quiet line while someone is in it, and the screens people show. You are never put in a
// call; you join by pressing the button.
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Icon} from '@astryxdesign/core/Icon';
import {MicrophoneIcon, PhoneIcon} from '@heroicons/react/24/outline';
import type {CallMessage, ClientMessage, RoomState} from '@crewsync/shared';
import type {ScreenSource} from '../electron/calls';
import {Call, type CallView} from './call';
import {useLaptopSettings} from './Look';
import {NotesButton, NotesLine, useCallNotes} from './CallNotesBar';

const css: Record<string, CSSProperties> = {
  bar: {borderBottom: '1px solid var(--color-border)', background: 'var(--color-background-surface)'},
  video: {width: '100%', maxHeight: '55vh', display: 'block', background: 'var(--color-background-body)', borderRadius: 'var(--radius-container)', border: '1px solid var(--color-border)'},
  sources: {display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 'var(--spacing-3)', maxHeight: '55vh', overflow: 'auto'},
  source: {font: 'inherit', color: 'inherit', textAlign: 'start', cursor: 'pointer', padding: 'var(--spacing-2)', minWidth: 0, background: 'var(--color-background-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)'},
  thumb: {width: '100%', aspectRatio: '16 / 10', objectFit: 'contain', display: 'block'},
};
type Peers = {onPeer: (l: (from: string, payload: unknown) => void) => () => void};

export function useCall({state, status, myId, send, peers}: {state: RoomState | null; status: string; myId: string | undefined; send: (m: ClientMessage) => boolean; peers: Peers}) {
  const [settings] = useLaptopSettings();
  const isOn = settings?.calls === true;
  const [view, setView] = useState<CallView | null>(null);
  const call = useRef<Call | null>(null);
  const roomId = state?.roomId;
  useEffect(() => {
    if (!isOn || !roomId || !myId) return;
    const c = new Call(myId, (payload, to) => void send({type: 'peer', ...(to ? {to} : {}), payload}), setView, {
      mic: () => navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}}),
      screen: () => navigator.mediaDevices.getDisplayMedia({video: {frameRate: {max: 15}}, audio: false}),
    });
    call.current = c;
    setView(c.view);
    const off = peers.onPeer((from, p) => {
      const m = p as CallMessage | null;
      if (m && (m.kind === 'call' || m.kind === 'call-signal')) void c.onPeer(from, m);
    });
    const bye = () => c.leave();
    window.addEventListener('pagehide', bye);
    return () => {
      window.removeEventListener('pagehide', bye);
      off();
      c.leave();
      call.current = null;
      setView(null);
    };
  }, [isOn, roomId, myId]);
  // On first connecting and after every drop.
  useEffect(() => {
    if (status === 'connected') call.current?.connected();
  }, [status, isOn, roomId, myId]);
  const here = (state?.members ?? []).filter(m => m.online && !m.hasLeft).map(m => m.id).join();
  useEffect(() => call.current?.present(here ? here.split(',') : []), [here]);
  const notes = useCallNotes(isOn && view ? call.current : null, view);
  return {view: isOn ? view : null, call: call.current, notes};
}
type Using = ReturnType<typeof useCall>;

function Media({stream, isSound, label}: {stream: MediaStream; isSound?: boolean; label: string}) {
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => {
    if (!el.current) return;
    el.current.srcObject = stream;
    void el.current.play().catch(() => {});
  }, [stream]);
  return isSound ? <audio ref={el} autoPlay /> : <video ref={el} autoPlay muted playsInline style={css.video} aria-label={label} onDoubleClick={() => void el.current?.requestFullscreen()} />;
}

export function CallButton({use, canSend, hasOthers}: {use: Using; canSend: boolean; hasOthers: boolean}) {
  if (!use.view || use.view.isIn || use.view.others.length || !hasOthers) return null;
  return <Button label="Start a call" tooltip="Talk with your crew" isIconOnly size="sm" variant="ghost" icon={<Icon icon={PhoneIcon} size="sm" />} isDisabled={!canSend} onClick={() => void use.call?.join()} />;
}

export function CallBar({use, state, canSend, send}: {use: Using; state: RoomState | null; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [isPicking, setIsPicking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const v = use.view;
  const c = use.call;
  const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? 'Someone';
  if (!v || !c) return null;
  const notes = <NotesLine use={use.notes} isIn={v.isIn} name={name} canSend={canSend} send={send} />;
  if (!v.isIn && !v.others.length) return use.notes.view?.lines.length ? <VStack paddingInline={4} paddingBlock={2} style={css.bar}>{notes}</VStack> : null;
  const names = v.others.map(name);
  const failed = v.others.filter(id => v.links[id] === 'failed').map(name);
  const waiting = v.isIn && v.others.some(id => v.links[id] !== 'connected' && v.links[id] !== 'failed');
  const who = names.length ? names.join(', ') : 'only you so far';
  return (
    <VStack gap={2} paddingInline={4} paddingBlock={2} style={css.bar}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Icon icon={v.isIn ? MicrophoneIcon : PhoneIcon} size="sm" />
        <StackItem size="fill" style={{minWidth: 160}}>
          <Text>{v.isIn ? `In a call: ${who}` : `${who} ${names.length === 1 ? 'is' : 'are'} in a call`}</Text>
        </StackItem>
        {v.isIn ? (
          <>
            {!v.noMic && <Button label={v.isMuted ? 'Unmute' : 'Mute'} size="sm" onClick={() => c.mute(!v.isMuted)} />}
            {v.myScreen ? <Button label="Stop showing" size="sm" variant="primary" onClick={() => c.stopScreen()} /> : <Button label="Show a window…" size="sm" onClick={() => setIsPicking(true)} />}
            {v.others.length > 0 && <NotesButton use={use.notes} />}
            <Button label="Leave call" size="sm" onClick={() => (setNote(null), c.leave())} />
          </>
        ) : (
          <Button label="Join call" size="sm" variant="primary" isDisabled={!canSend} onClick={() => void c.join()} />
        )}
      </HStack>
      {(v.noMic || v.myScreen || failed.length > 0 || waiting || note) && (
        <Text type="supporting" color="secondary">
          {[v.noMic && `${v.noMic}. You can listen.`, v.myScreen && 'Everyone in the call sees the window you picked.', waiting && 'Connecting…', failed.length > 0 && `No direct way to ${failed.join(', ')} from this network. A phone hotspot often helps.`, note].filter(Boolean).join(' ')}
        </Text>
      )}
      {notes}
      {Object.entries(v.sounds).map(([id, s]) => <Media key={id} stream={s} isSound label={name(id)} />)}
      {Object.entries(v.screens).map(([id, s]) => (
        <VStack key={id} gap={1}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Text type="supporting" color="secondary">{`${name(id)} shows a window${hidden.includes(id) ? '' : '. Double-click it for full screen'}`}</Text>
            </StackItem>
            <Button label={hidden.includes(id) ? 'Show it' : 'Hide it'} size="sm" variant="ghost" onClick={() => setHidden(h => (h.includes(id) ? h.filter(x => x !== id) : [...h, id]))} />
          </HStack>
          {!hidden.includes(id) && <Media stream={s} label={`${name(id)}'s window`} />}
        </VStack>
      ))}
      <SourcePicker isOpen={isPicking} onClose={() => setIsPicking(false)} onPick={async id => {
        setIsPicking(false);
        if (await window.crewsync.calls.choose(id)) setNote(await c.shareScreen());
      }} />
    </VStack>
  );
}

function SourcePicker({isOpen, onClose, onPick}: {isOpen: boolean; onClose: () => void; onPick: (id: string) => void}) {
  const [all, setAll] = useState<ScreenSource[] | null>(null);
  useEffect(() => {
    if (!isOpen) return setAll(null);
    void window.crewsync.calls.sources().then(setAll);
  }, [isOpen]);
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={760} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>What to show</Heading>
        <Text color="secondary">Only what you pick is shown, only to people in the call, and nothing is recorded. Close anything private first.</Text>
        {!all ? (
          <Text color="secondary">Looking for windows…</Text>
        ) : (
          <div style={css.sources}>
            {all.map(s => (
              <button key={s.id} type="button" style={css.source} aria-label={`Show ${s.name}`} onClick={() => onPick(s.id)}>
                <VStack gap={2}>
                  <img src={s.picture} alt="" style={css.thumb} />
                  <Text type="supporting" maxLines={2}>{s.name}</Text>
                </VStack>
              </button>
            ))}
          </div>
        )}
        <HStack>
          <Button label="Cancel" size="sm" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
