// Keeping teammates' shared terminals on this laptop and scrolling back through them, and the other side:
// seeing who keeps yours, and stopping it.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Dialog} from '@astryxdesign/core/Dialog';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {Slider} from '@astryxdesign/core/Slider';
import {Switch} from '@astryxdesign/core/Switch';
import type {RoomState} from '@crewsync/shared';
import type {Recording, Replay} from '../electron/replay';
import type {ReplayView} from '../electron/replay-talk';
import type {LaptopSettings} from '../electron/laptop-settings';
import type {RoomStatus, TermStore} from './useRoom';
import {useLaptopSettings} from './Look';
import {xtermOptions} from './Terminal';
import {followLook} from './termLook';
import {followSize} from './theirSize';

/** Tells the main process who is in the room now, and passes it what teammates' terminals print. */
export function useCrewNow(state: RoomState | null, myId: string | undefined, status: RoomStatus, terms: TermStore) {
  const online = (state?.members ?? []).filter(m => m.online && !m.hasLeft && m.id !== myId).map(m => ({id: m.id, name: m.name}));
  const now = JSON.stringify({connected: status === 'connected' && !!state, me: myId ?? null, online});
  useEffect(() => window.crewsync.crewNow(JSON.parse(now)), [now]);
  const names = useRef(new Map<string, string>());
  names.current = new Map((state?.members ?? []).map(m => [m.id, m.name]));
  useEffect(() => {
    const off = terms.subscribe((from, data) => window.crewsync.replay.term(from, names.current.get(from) ?? 'Someone', data));
    return () => void off();
  }, [terms]);
}

export function useReplayView(): ReplayView {
  const [v, setV] = useState<ReplayView>({asks: [], keepers: [], mine: []});
  useEffect(() => {
    void window.crewsync.replay.view().then(setV);
    return window.crewsync.replay.onView(setV);
  }, []);
  return v;
}

/** "Ben would like to keep your terminal": yes or no, for this one person. */
export function ReplayAsks({view}: {view: ReplayView}) {
  if (!view.asks.length) return null;
  return (
    <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
      {view.asks.map(p => (
        <Banner
          key={p.id}
          status="info"
          title={`${p.name} would like to keep what your terminal shows`}
          description="Only what your crew can already watch live, without keys and passwords. It is kept on their laptop so they can scroll back later. You can stop it at any time."
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Allow" size="sm" variant="primary" onClick={() => window.crewsync.replay.decide(p.id, true)} />
              <Button label="Don't allow" size="sm" variant="ghost" onClick={() => window.crewsync.replay.decide(p.id, false)} />
            </HStack>
          }
        />
      ))}
    </VStack>
  );
}

/** Next to "Your crew can watch": who is keeping it, and a way to stop that. */
export function ReplayKeepers({view}: {view: ReplayView}) {
  if (!view.keepers.length) return null;
  return (
    <HStack gap={1} vAlign="center">
      <Text type="supporting" color="secondary">
        {`${view.keepers.map(k => k.name).join(', ')} ${view.keepers.length > 1 ? 'keep' : 'keeps'} a replay`}
      </Text>
      <Button label="Stop replay" size="sm" variant="ghost" onClick={() => view.keepers.forEach(k => window.crewsync.replay.decide(k.id, false))} />
    </HStack>
  );
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const size = (b: number) => (b < 100_000 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1_000_000).toFixed(1)} MB`);

function ReplayDialog({id, onClose}: {id: string; onClose: () => void}) {
  const host = useRef<HTMLElement | null>(null);
  const term = useRef<XTerm | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [at, setAt] = useState(0);
  const last = replay?.steps.at(-1)?.at ?? 0;
  useEffect(() => {
    void window.crewsync.replay.read(id).then(r => {
      setReplay(r);
      setAt(r?.steps.at(-1)?.at ?? 0);
    });
  }, [id]);
  useEffect(() => {
    if (!host.current) return;
    const t = new XTerm({...xtermOptions(), disableStdin: true, cursorBlink: false, scrollback: 50_000});
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host.current);
    fit.fit();
    term.current = t;
    const offLook = followLook(t);
    const offSize = followSize(t, fit, host.current);
    return () => {
      offLook();
      offSize();
      t.dispose();
      term.current = null;
    };
  }, []);
  const show = useCallback(
    (to: number) => {
      const t = term.current;
      if (!t || !replay) return;
      t.reset();
      t.write(replay.steps.filter(s => s.at <= to).map(s => s.data).join(''));
    },
    [replay],
  );
  useEffect(() => show(last), [show, last]);
  return (
    <Dialog isOpen onOpenChange={o => !o && onClose()} width="min(1100px, 92vw)" maxHeight="90dvh" padding={5}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="center">
          <Heading level={3}>{replay ? `${replay.name}'s terminal` : 'Replay'}</Heading>
          <Text color="secondary">{replay ? new Date(replay.startedAt + at).toLocaleString() : ''}</Text>
          <StackItem size="fill" />
          <Button label="Close" onClick={onClose} />
        </HStack>
        <StackItem ref={host} style={{height: '58vh', minWidth: 0, overflow: 'auto'}} />
        <Slider
          label="Moment"
          min={0}
          max={Math.max(1, last)}
          step={Math.max(1, Math.round(last / 200))}
          value={Math.min(at, Math.max(1, last))}
          valueDisplay="text"
          formatValue={v => `${clock(v)} of ${clock(last)}`}
          onChange={(v: number) => setAt(v)}
          onChangeEnd={(v: number) => show(v)}
        />
        <Text type="supporting" color="secondary">
          Scroll up in the terminal to read back, or drag to see how it looked at a moment.
        </Text>
      </VStack>
    </Dialog>
  );
}

/** Under the live terminals: the switch, and what was kept. */
export function ReplayPanel({view, inRoom}: {view: ReplayView; inRoom: boolean}) {
  const [s, change] = useLaptopSettings();
  const [list, setList] = useState<Recording[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => void window.crewsync.replay.list().then(setList), []);
  useEffect(() => {
    load();
    return window.crewsync.replay.onChanged(load);
  }, [load, inRoom]);
  if (!s || !inRoom) return null;
  const said = {waiting: 'has not answered yet', yes: 'said yes', no: 'said no'};
  return (
    <VStack gap={3} padding={4}>
      <Heading level={3} accessibilityLevel={2}>
        Earlier sessions
      </Heading>
      <Switch
        label="Keep my crew's terminals to scroll back"
        description="Only on this laptop, only what they share, and only from people who say yes. The oldest are deleted after about 60 MB."
        value={s.record}
        onChange={v => change({record: v})}
      />
      {s.record && view.mine.length > 0 && (
        <Text type="supporting" color="secondary">
          {view.mine.map(p => `${p.name} ${said[p.answer]}`).join(' · ')}
        </Text>
      )}
      {list.length > 0 && (
        <List density="compact">
          {list.map(r => (
            <ListItem
              key={r.id}
              label={r.name}
              description={`${new Date(r.startedAt).toLocaleString()} · ${clock(r.endedAt - r.startedAt)} · ${size(r.bytes)}${r.live ? ' · still going' : ''}`}
              endContent={
                <HStack gap={1}>
                  <Button label="Look back" size="sm" onClick={() => setOpen(r.id)} />
                  <Button label="Delete" size="sm" variant="ghost" onClick={() => void window.crewsync.replay.remove(r.id)} />
                </HStack>
              }
            />
          ))}
        </List>
      )}
      {open && <ReplayDialog id={open} onClose={() => setOpen(null)} />}
    </VStack>
  );
}

export function ReplaySettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <Selector
      label="Teammates keeping my terminal"
      description="They can only keep what you let the room watch, and only with your yes. What they already kept stays on their laptop."
      value={s.letReplay}
      onChange={v => v && change({letReplay: v as LaptopSettings['letReplay']})}
      options={[
        {value: 'ask', label: 'Ask me each time'},
        {value: 'yes', label: 'Always allow'},
        {value: 'no', label: 'Never allow'},
      ]}
    />
  );
}
