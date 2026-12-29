// The project's files as a tree, with each teammate's face on the files they (or their AI) are busy
// with: claimed, named in their task, or edited in the last ten minutes. Updates as the room changes.
import {every} from './lowPower';
import {SaveTools} from './History';
import ProjectDocs from './ProjectDocs';
import {useEffect, useMemo, useState} from 'react';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Switch} from '@astryxdesign/core/Switch';
import {TreeList, type TreeListItemData} from '@astryxdesign/core/TreeList';
import {Avatar} from '@astryxdesign/core/Avatar';
import {AvatarGroup} from '@astryxdesign/core/AvatarGroup';
import type {RoomState} from '@crewsync/shared';
import {editedFile} from './editedFile';

const SHOW_KEY = 'crewsync.fileFaces';
const RECENT = 10 * 60_000;

type Busy = {who: string; why: string};

/** Who is on which file, and why, from the room state. */
function busyFiles(state: RoomState | null, myId: string | undefined, now: number): Map<string, Busy[]> {
  const out = new Map<string, Busy[]>();
  if (!state) return out;
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const add = (path: string, who: string, why: string) => {
    const list = out.get(path) ?? [];
    if (!list.some(b => b.who === who)) list.push({who, why});
    out.set(path, list);
  };
  for (const c of state.claims) add(c.path, c.owner, `${name(c.owner)} claimed it: ${c.reason}`);
  for (const m of state.members) if (!m.hasLeft) for (const f of m.files) add(f, m.id, m.id === myId ? 'In your task' : `In ${name(m.id)}'s task`);
  for (const l of state.log) {
    const path = now - l.at < RECENT && editedFile(l.text);
    if (path) add(path, l.by, `${l.by === myId ? 'Your' : `${name(l.by)}'s`} AI ${l.text}`);
  }
  return out;
}

type Node = {name: string; path: string; children: Map<string, Node>; isFile: boolean};

function buildTree(paths: string[]): Node {
  const root: Node = {name: '', path: '', children: new Map(), isFile: false};
  for (const p of paths) {
    let at = root;
    const parts = p.split('/');
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (!at.children.has(part)) at.children.set(part, {name: part, path, children: new Map(), isFile: i === parts.length - 1});
      at = at.children.get(part)!;
    });
  }
  return root;
}

export default function ProjectPanel(props: {state: RoomState | null; myId: string | undefined; onOpen?: (path: string) => void}) {
  const [paths, setPaths] = useState<string[]>([]);
  const [show, setShow] = useState(localStorage.getItem(SHOW_KEY) !== 'off');
  useEffect(() => {
    let alive = true;
    const load = () => void window.crewsync.projectFiles().then(p => alive && setPaths(p));
    load();
    const stop = every(8000, load);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const now = Date.now();
  const busy = useMemo(() => (show ? busyFiles(props.state, props.myId, now) : new Map<string, Busy[]>()), [props.state, props.myId, show, now]);
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? id;
  // Files someone is on but not on this laptop yet (new on their side) still show up.
  const all = useMemo(() => [...new Set([...paths, ...busy.keys()])].sort(), [paths, busy]);

  const toItems = (node: Node): TreeListItemData[] =>
    [...node.children.values()]
      .sort((a, b) => Number(a.isFile) - Number(b.isFile) || a.name.localeCompare(b.name))
      .map(n => {
        const here = n.isFile ? (busy.get(n.path) ?? []) : [...busy.entries()].filter(([p]) => p.startsWith(n.path + '/')).flatMap(([, b]) => b);
        const people = [...new Set(here.map(b => b.who))];
        return {
          id: n.path,
          label: n.isFile ? <Text type="code">{n.name}</Text> : <Text weight="semibold">{n.name}</Text>,
          description: n.isFile && here.length ? here.map(b => b.why).join(' · ') : undefined,
          endContent: people.length ? (
            <AvatarGroup size="xsm">
              {people.map(id => (
                <Avatar key={id} name={name(id)} />
              ))}
            </AvatarGroup>
          ) : undefined,
          isExpanded: !n.isFile && people.length > 0 ? true : undefined,
          children: n.isFile ? undefined : toItems(n),
          onClick: n.isFile && props.onOpen ? () => props.onOpen!(n.path) : undefined,
        };
      });

  return (
    <VStack gap={3}>
      <Switch
        label="Show who's on which file"
        value={show}
        onChange={v => {
          localStorage.setItem(SHOW_KEY, v ? 'on' : 'off');
          setShow(v);
        }}
      />
      <SaveTools />
      <ProjectDocs />
      {all.length === 0 ? (
        <EmptyState title="This folder is empty" description="Ask your AI to start something, or put files in the project folder. They show up here by themselves." />
      ) : (
        <TreeList items={toItems(buildTree(all))} density="compact" />
      )}
      {all.length >= 3000 && (
        <HStack>
          <Text type="supporting" color="secondary">
            Showing the first 3000 files.
          </Text>
        </HStack>
      )}
    </VStack>
  );
}
