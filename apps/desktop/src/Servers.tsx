// The dev servers of this laptop's projects in one list, each with its port and a play button.
import {useCallback, useEffect, useRef, useState, type CSSProperties} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useLaptopSettings} from './Look';
import {Card} from '@astryxdesign/core/Card';
import {Icon} from '@astryxdesign/core/Icon';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {List, ListItem} from '@astryxdesign/core/List';
import {Heading, Text} from '@astryxdesign/core/Text';
import {PlayIcon, RectangleStackIcon, ServerStackIcon, StopIcon, XMarkIcon} from '@heroicons/react/24/outline';
import type {ServerCard} from '../electron/dev-server';
import type {DevState, useDevServer} from './DevServer';

/** Several servers behind one play button. */
type Group = {name: string; ids: string[]};
const GROUPS = 'crewsync.server-groups';
const groupsNow = (): Group[] => {
  try {
    return (JSON.parse(localStorage.getItem(GROUPS) ?? '[]') as Group[]).filter(g => g?.name && Array.isArray(g.ids));
  } catch {
    return [];
  }
};
type Clash = {card: ServerCard; port: number | null; who: string | null; isUp: boolean};
export type Running = {isQuiet?: boolean; id: string; terminal: string; name: string; url: string | null; state: Exclude<DevState, 'off'>};
const PORTS = 'crewsync.server-ports'; // what each server really used the last time
const ports = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(PORTS) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};
const learn = (id: string, url: string) => {
  const p = Number(new URL(url).port);
  if (p) localStorage.setItem(PORTS, JSON.stringify({...ports(), [id]: p}));
};

export function useServers(o: {dir: string | undefined; dev: ReturnType<typeof useDevServer>; say: (text: string) => void; show: (terminal: string) => void}) {
  const [cards, setCards] = useState<ServerCard[] | null>(null);
  const [running, setRunning] = useState<Running[]>([]);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [settings] = useLaptopSettings();
  const helps = useRef(true);
  helps.current = settings?.portHelp !== false;
  const all = useRef<ServerCard[]>([]);
  const on = useRef(o);
  on.current = o;
  const now = useRef(running);
  now.current = running;
  const change = (id: string, c: Partial<Running>) => setRunning(all => all.map(r => (r.id === id ? {...r, ...c} : r)));

  const refresh = useCallback(async () => {
    const found = await window.crewsync.servers();
    all.current = found;
    setCards(found);
    return found;
  }, []);
  const open = async (url: string) => {
    const r = await window.crewsync.browser.go(url);
    if (!r.ok && r.error) on.current.say(r.error);
  };

  useEffect(
    () =>
      window.crewsync.onServerUrl((terminal, url) => {
        const r = now.current.find(x => x.terminal === terminal);
        if (!r) return;
        learn(r.id, url);
        change(r.id, {url, state: 'running'});
        on.current.say(`${r.name} is running`);
        if (!r.isQuiet) void open(url);
      }),
    [],
  );
  const here = o.dev.url;
  useEffect(() => {
    if (here && o.dir) learn(o.dir, here);
  }, [here, o.dir]);

  const clash = async (id: string, port: number | null, isUp = false) => {
    const card = all.current.find(c => c.id === id) ?? (await refresh()).find(c => c.id === id);
    if (!card || !helps.current) return false;
    const at = port ?? card.port;
    const who = at ? await window.crewsync.portUser(id, at) : null;
    if (isUp && !who) return false; // it is this server, running already
    setClashes(c => [...c.filter(x => x.card.id !== id), {card, port: at, who: who?.name ?? null, isUp}]);
    return true;
  };
  useEffect(() => {
    if (o.dev.state !== 'stopped') return;
    void window.crewsync.previewState('preview').then(p => p.isClash && void clash('here', p.clash));
  }, [o.dev.state]);

  // Has one stopped? Its shell waits for a command again.
  const live = running.filter(r => r.state !== 'stopped').map(r => r.terminal).join('\n');
  useEffect(() => {
    if (!live) return;
    const idle = new Map<string, number>();
    const t = setInterval(() => {
      for (const terminal of live.split('\n'))
        void window.crewsync.previewState(terminal).then(p => {
          idle.set(terminal, p.isIdle ? (idle.get(terminal) ?? 0) + 1 : 0);
          const r = now.current.find(x => x.terminal === terminal);
          if (idle.get(terminal) !== 3 || !r) return;
          change(r.id, {state: 'stopped', url: null});
          on.current.say(`${r.name} stopped. Its terminal says why.`);
          if (p.isClash) void clash(r.id, p.clash);
        });
    }, 1500);
    return () => clearInterval(t);
  }, [live]);

  /** taken: that port is in use, so it gets a free one. isQuiet: its page doesn't open. */
  const start = async (card: ServerCard, how: {taken?: number; isQuiet?: boolean} = {}) => {
    const to = await window.crewsync.serverPort(card.id, how.taken ?? null);
    if (how.taken && !to) return on.current.say('No free port was found near that one.');
    if (card.isHere && !to) {
      if (card.isUp && (await clash(card.id, card.port, true))) return;
      return on.current.dev.start('crew');
    }
    if (card.isHere) on.current.dev.stop();
    const fresh = (await refresh()).find(c => c.id === card.id);
    if (!fresh) return on.current.say(`${card.name} is no longer there.`);
    if (!to && fresh.port && (fresh.isUp || !fresh.command)) {
      if (fresh.command && (await clash(card.id, fresh.port, true))) return;
      return how.isQuiet ? undefined : open(`http://localhost:${fresh.port}/`);
    }
    const terminal = `server:${card.id}`;
    setRunning(all => [...all.filter(r => r.id !== card.id), {id: card.id, terminal, name: card.name, url: null, state: 'starting', isQuiet: how.isQuiet}]);
    on.current.say(to ? `Starting ${card.name} on port ${to}…` : `Starting ${card.name}…`);
    // Its terminal needs a moment to open.
    for (let i = 0; i < 24; i++) {
      await new Promise(r => setTimeout(r, 500));
      const r = await window.crewsync.startServer(terminal);
      if (r.ok) return;
      if (r.isEarly) continue;
      on.current.say(r.error ?? 'It could not be started');
      break;
    }
    setRunning(all => all.filter(r => r.id !== card.id));
  };
  const stop = (id: string) => {
    if (id === 'here' && !now.current.some(r => r.id === id)) return on.current.dev.stop();
    setRunning(all => all.filter(r => r.id !== id)); // its terminal goes away, and what ran in it
  };
  /** The first one of a group opens its page, the others only start. */
  const startAll = (some: ServerCard[]) => void Promise.all(some.map((c, i) => start(c, {isQuiet: i > 0})));
  return {clash: clashes[0] ?? null, closeClash: () => setClashes(c => c.slice(1)), startAll, hasGroups: settings?.serverGroups !== false, cards, running, dev: o.dev, dir: o.dir, refresh, start, stop, open, show: o.show};
}
export type Servers = ReturnType<typeof useServers>;

const FEW = 5;
const styles: Record<string, CSSProperties> = {
  box: {width: '100%', maxWidth: 440, marginInline: 'auto'},
  list: {maxHeight: '60vh', overflowY: 'auto'},
};

export default function ServerList({servers, onDone}: {servers: Servers; onDone?: () => void}) {
  const [isAll, setIsAll] = useState(false);
  const [making, setMaking] = useState(false);
  const [groups, setGroups] = useState(groupsNow);
  const save = (g: Group[]) => (localStorage.setItem(GROUPS, JSON.stringify(g)), setGroups(g));
  const {cards, running, dev} = servers;
  useEffect(() => {
    void servers.refresh();
  }, [servers.refresh, running.length, dev.state]);
  if (!cards) return null;
  if (!cards.length)
    return (
      <Text color="secondary" justify="center">
        No dev servers yet. One shows up here when a project has a dev or start script in its package.json, or a .claude/launch.json.
      </Text>
    );
  if (making) return <GroupForm cards={cards} onSave={g => (g && save([...groups.filter(x => x.name !== g.name), g]), setMaking(false))} />;
  const known = ports();
  const rows = cards.map(c => {
    const r = running.find(x => x.id === c.id);
    const state: DevState = r ? r.state : c.isHere ? dev.state : 'off';
    const url = r ? r.url : c.isHere ? dev.url : null;
    const port = (url && Number(new URL(url).port)) || (c.isHere ? known[servers.dir ?? ''] : known[c.id]) || c.port;
    return {c, state, url, port, isBusy: state === 'starting' || state === 'running'};
  });
  // What runs is never hidden behind "See all".
  const first = [...rows.filter(r => r.isBusy), ...rows.filter(r => !r.isBusy)].slice(0, FEW);
  const shown = isAll ? rows : rows.filter(r => first.includes(r));
  const bundles = (servers.hasGroups ? groups : [])
    .map(g => ({g, own: g.ids.flatMap(id => rows.filter(r => r.c.id === id))}))
    .filter(b => b.own.length);
  return (
    <VStack gap={2} hAlign="center" style={styles.box}>
      <Card padding={0} width="100%">
        <div style={styles.list}>
          <List hasDividers>
            {bundles.map(({g, own}) => {
              const isOn = own.every(r => r.isBusy);
              return (
                <ListItem
                  key={`group ${g.name}`}
                  startContent={<Icon icon={RectangleStackIcon} size="sm" color="secondary" />}
                  label={g.name}
                  description={own.map(r => r.c.name).join(', ')}
                  endContent={
                    <HStack gap={1} vAlign="center">
                      <Button label={`Remove the group ${g.name}`} tooltip="Remove this group. Its servers stay in the list" isIconOnly size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} size="sm" />} onClick={() => save(groups.filter(x => x !== g))} />
                      <Button
                        label={isOn ? `Stop all of ${g.name}` : `Start all of ${g.name}`}
                        tooltip={isOn ? 'Stop them all' : 'Start them all'}
                        isIconOnly
                        icon={<Icon icon={isOn ? StopIcon : PlayIcon} size="sm" />}
                        onClick={() => {
                          if (isOn) return own.forEach(r => servers.stop(r.c.id));
                          servers.startAll(own.filter(r => !r.isBusy).map(r => r.c));
                          onDone?.();
                        }}
                      />
                    </HStack>
                  }
                />
              );
            })}
            {shown.map(({c, state, url, port, isBusy}) => (
              <ListItem
                key={c.id}
                startContent={<Icon icon={ServerStackIcon} size="sm" color="secondary" />}
                label={c.name}
                description={state === 'starting' ? 'Starting…' : state === 'running' ? 'Running' : state === 'stopped' ? 'Stopped' : undefined}
                onClick={url ? () => (void servers.open(url), onDone?.()) : undefined}
                endContent={
                  <HStack gap={3} vAlign="center">
                    {port && <Text color="secondary" hasTabularNumbers>{`:${port}`}</Text>}
                    <Button
                      label={isBusy ? `Stop ${c.name}` : c.isUp && !c.isHere ? `Open ${c.name}` : `Start ${c.name}`}
                      tooltip={isBusy ? 'Stop it' : c.isUp && !c.isHere ? 'It is running already: open it' : c.command ? `${c.project}: ${c.command}` : 'Open it'}
                      isIconOnly
                      icon={<Icon icon={isBusy ? StopIcon : PlayIcon} size="sm" />}
                      onClick={() => {
                        if (isBusy) return servers.stop(c.id);
                        void servers.start(c);
                        onDone?.();
                      }}
                    />
                  </HStack>
                }
              />
            ))}
          </List>
        </div>
      </Card>
      {rows.length > shown.length && <Button label="See all" size="sm" variant="ghost" onClick={() => setIsAll(true)} />}
      {servers.hasGroups && cards.length > 1 && <Button label="Start several together" size="sm" variant="ghost" onClick={() => setMaking(true)} />}
      {isAll && rows.length > FEW && <Button label="See fewer" size="sm" variant="ghost" onClick={() => setIsAll(false)} />}
    </VStack>
  );
}

function GroupForm({cards, onSave}: {cards: ServerCard[]; onSave: (g: Group | null) => void}) {
  const [name, setName] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const names = ids.map(id => cards.find(c => c.id === id)!.name);
  return (
    <VStack gap={4} style={styles.box}>
      <VStack gap={1}>
        <Heading level={3}>Start several together</Heading>
        <Text color="secondary">Tick them in the order you want. The first one opens in the browser.</Text>
      </VStack>
      <VStack gap={2} style={styles.list}>
        {cards.map(c => (
          <CheckboxInput key={c.id} label={c.name} description={c.name === c.project ? undefined : c.project} value={ids.includes(c.id)} onChange={on => setIds(all => (on ? [...all, c.id] : all.filter(x => x !== c.id)))} />
        ))}
      </VStack>
      <TextInput label="Name of the group" placeholder={names.join(' + ') || 'Website + API'} value={name} onChange={v => setName(v.slice(0, 60))} />
      <HStack gap={2}>
        <Button label="Save the group" variant="primary" isDisabled={ids.length < 2} onClick={() => onSave({name: name.trim() || names.join(' + ').slice(0, 60), ids})} />
        <Button label="Cancel" variant="ghost" onClick={() => onSave(null)} />
      </HStack>
    </VStack>
  );
}

/** A server wants a port something else is on. */
export function PortClash({servers}: {servers: Servers}) {
  const c = servers.clash;
  const at = c?.port ? `Port ${c.port}` : 'Its port';
  const close = servers.closeClash;
  return (
    <Dialog isOpen={!!c} onOpenChange={o => !o && close()} width={460} padding={6}>
      {c && (
        <VStack gap={4}>
          <Heading level={3}>{`${at} is taken`}</Heading>
          <Text>{`${c.card.name} can't start there: ${c.who ? `${c.who} is` : 'another program is'} using it. ${c.port ? 'It can run on the next free port instead, just this time.' : 'Close the other program and try again.'}`}</Text>
          <HStack gap={2} wrap="wrap">
            {c.port && <Button label="Use a free port" variant="primary" onClick={() => (close(), void servers.start(c.card, {taken: c.port!}))} />}
            {c.isUp && c.port && <Button label="Open what is there" onClick={() => (close(), void servers.open(`http://localhost:${c.port}/`))} />}
            <Button label="Cancel" variant="ghost" onClick={close} />
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
}
