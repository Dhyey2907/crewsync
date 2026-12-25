// The Explore page: a map of the project (which files use each other, who is where, what breaks often), a tour for
// someone new, and a timelapse of how it grew. The map and the timelapse are read on this laptop and not sent.
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Markdown} from '@astryxdesign/core/Markdown';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {TextInput} from '@astryxdesign/core/TextInput';
import {normalizePath, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {MapFile, ProjectMap} from '../electron/explore';
import {CrewAvatar} from './Profile';
import {useCursors} from './EditorPane';
import Timelapse from './Timelapse';
import ProjectPage from './ProjectPage';
import Changes from './Changes';
import UnusedFiles from './Unused';
import WhatIf from './WhatIf';
import {useLaptopSettings} from './Look';
import {useJump} from './jump';
import BigPicture from './BigPicture';
import {every} from './lowPower';

type Props = {state: RoomState | null; myId: string | undefined; canSend: boolean; send: (m: ClientMessage) => boolean; onOpen: ((path: string) => void) | undefined; onAi: (text: string) => void};
const css: Record<string, CSSProperties> = {
  board: {position: 'relative'},
  lines: {position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible', zIndex: 0},
  groups: {display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 'var(--spacing-4)', alignItems: 'start'},
  group: {border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)', padding: 'var(--spacing-3)', background: 'var(--color-background-card)', minWidth: 0},
  file: {
    position: 'relative', zIndex: 1, // above the lines
    font: 'inherit', fontSize: 'var(--font-size-sm)', color: 'var(--color-text-primary)', background: 'var(--color-background-surface)', cursor: 'pointer', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    border: '1px solid var(--color-border)', borderRadius: 'var(--radius-inner)', padding: 'var(--spacing-1) var(--spacing-2)', display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)',
  },
};
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const folderOf = (p: string) => p.split('/').slice(0, -1).slice(0, 3).join('/') || 'Top folder';

function MapView({state, myId, onOpen, onAi}: Props) {
  const [laptop] = useLaptopSettings();
  const [asked, setAsked] = useState<string | null>(null);
  const [map, setMap] = useState<ProjectMap | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const board = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Array<{x1: number; y1: number; x2: number; y2: number; out: boolean}>>([]);
  const cursors = useCursors(state);
  const load = useCallback(() => void window.crewsync.explore.map().then(m => setMap(old => (JSON.stringify(old) === JSON.stringify(m) ? old : m))), []);
  useEffect(load, [load]);
  const [view, setView] = useState('files');
  const isBig = view === 'big' && !!laptop?.bigPicture;
  useEffect(() => (isBig ? every(20_000, load) : undefined), [isBig, load]);
  const views = laptop?.bigPicture && (
    <SegmentedControl label="Show" value={isBig ? 'big' : 'files'} onChange={setView} size="sm">
      <SegmentedControlItem value="files" label="Files" />
      <SegmentedControlItem value="big" label="Big picture" />
    </SegmentedControl>
  );

  const usedBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const f of map?.files ?? []) for (const u of f.uses) m.set(u, [...(m.get(u) ?? []), f.path]);
    return m;
  }, [map]);
  const here = useMemo(() => {
    const at = new Map<string, Set<string>>();
    const add = (path: string, who: string) => at.set(path, (at.get(path) ?? new Set()).add(who));
    for (const c of state?.claims ?? []) add(normalizePath(c.path), c.owner);
    for (const [who, c] of cursors) if (c.path) add(c.path, who);
    return at;
  }, [state?.claims, cursors]);
  const file = map?.files.find(f => f.path === picked);
  const near = new Set(file ? [...file.uses, ...(usedBy.get(file.path) ?? [])] : []);
  const words = search.trim().toLowerCase();
  const groups = useMemo(() => {
    const g = new Map<string, MapFile[]>();
    for (const f of map?.files ?? []) if (!words || f.path.toLowerCase().includes(words)) g.set(folderOf(f.path), [...(g.get(folderOf(f.path)) ?? []), f]);
    return [...g].sort((a, b) => a[0].localeCompare(b[0]));
  }, [map, words]);

  // The lines of the picked file, drawn between where the chips really are.
  useLayoutEffect(() => {
    const el = board.current;
    if (!el || !file) return setLines([]);
    const draw = () => {
      const zero = el.getBoundingClientRect();
      const mid = (path: string) => {
        const r = el.querySelector(`[data-file="${CSS.escape(path)}"]`)?.getBoundingClientRect();
        return r && {x: r.left + r.width / 2 - zero.left, y: r.top + r.height / 2 - zero.top};
      };
      const a = mid(file.path);
      const to = (p: string, out: boolean) => {
        const b = a && mid(p);
        return a && b ? [{x1: a.x, y1: a.y, x2: b.x, y2: b.y, out}] : [];
      };
      setLines([...file.uses.flatMap(p => to(p, true)), ...(usedBy.get(file.path) ?? []).flatMap(p => to(p, false))]);
    };
    draw();
    const seen = new ResizeObserver(draw);
    seen.observe(el);
    return () => seen.disconnect();
  }, [file, usedBy, groups]);

  if (!map) return <Text color="secondary">Reading the project…</Text>;
  if (!map.files.length) return <Text color="secondary">There are no files here yet.</Text>;
  const who = (id: string) => (id === myId ? 'You' : (state?.members.find(m => m.id === id)?.name ?? 'Someone'));
  const list = (paths: string[]) => (paths.length ? paths.map(nameOf).join(', ') : 'nothing here');
  if (isBig)
    return (
      <VStack gap={4}>
        <HStack>{views}</HStack>
        <BigPicture
          files={map.files}
          left={map.left}
          onFolder={f => {
            setSearch(f.includes('/') || map.files.some(x => x.path.startsWith(`${f}/`)) ? `${f}/` : '');
            setView('files');
          }}
        />
      </VStack>
    );
  return (
    <VStack gap={4}>
      {views && <HStack>{views}</HStack>}
      <HStack gap={3} vAlign="end" wrap="wrap">
        <StackItem size="fill" style={{minWidth: 200}}>
          <TextInput label="Find a file" value={search} onChange={setSearch} />
        </StackItem>
        <Button label="Read again" size="sm" onClick={load} />
      </HStack>
      <Text type="supporting" color="secondary">
        {`Pick a file to see what it uses and what uses it. ${map.hasGit ? 'A red edge: it needed fixing often in the last half year. Orange: more than once.' : 'Files that break often are marked once the project uses Git.'}${map.left ? ` ${map.left} more files are not shown.` : ''}`}
      </Text>
      {file && (
        <VStack gap={1} style={css.group}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill" style={{overflowWrap: 'anywhere'}}>
              <Text weight="semibold">{file.path}</Text>
            </StackItem>
            {laptop?.whatIf && <Button label="What if I change this?" size="sm" variant={asked === file.path ? 'primary' : 'secondary'} onClick={() => setAsked(a => (a === file.path ? null : file.path))} />}
            {onOpen && <Button label="Open file" size="sm" onClick={() => onOpen(file.path)} />}
            <Button label="Done" size="sm" variant="ghost" onClick={() => setPicked(null)} />
          </HStack>
          <Text type="supporting" color="secondary">{`Uses: ${list(file.uses)}`}</Text>
          <Text type="supporting" color="secondary">{`Used by: ${list(usedBy.get(file.path) ?? [])}`}</Text>
          {map.hasGit && <Text type="supporting" color="secondary">{`Last half year: ${file.changes === 1 ? '1 change' : `${file.changes} changes`}, ${file.fixes === 1 ? '1 fix' : `${file.fixes} fixes`}`}</Text>}
          {here.get(file.path) && <Text type="supporting" color="secondary">{`Here now: ${[...here.get(file.path)!].map(who).join(', ')}`}</Text>}
          {laptop?.whatIf && asked === file.path && <WhatIf key={file.path} file={file} usedBy={usedBy} hasGit={map.hasGit} who={[...new Set([file.path, ...(usedBy.get(file.path) ?? [])].flatMap(p => [...(here.get(p) ?? [])]))].map(who)} onAi={onAi} />}
        </VStack>
      )}
      <div ref={board} style={css.board}>
        <div style={css.groups}>
          {groups.map(([folder, files]) => (
            <div key={folder} style={css.group}>
              <VStack gap={2}>
                <Text type="label" color="secondary" maxLines={1}>{folder}</Text>
                <HStack gap={1} wrap="wrap">
                  {files.map(f => (
                    <button
                      key={f.path}
                      type="button"
                      data-file={f.path}
                      title={f.path}
                      aria-pressed={f.path === picked}
                      aria-label={`${f.path}${f.risk ? `, ${f.risk === 'often' ? 'breaks often' : 'broke more than once'}` : ''}${here.get(f.path) ? `, ${[...here.get(f.path)!].map(who).join(' and ')} here` : ''}`}
                      onClick={() => setPicked(f.path === picked ? null : f.path)}
                      style={{
                        ...css.file,
                        ...(f.path === picked ? {borderColor: 'var(--color-accent)', background: 'var(--color-accent-muted)'} : near.has(f.path) ? {borderColor: 'var(--color-accent)'} : file ? {opacity: 0.45} : {}),
                        ...(f.risk ? {borderInlineStart: `3px solid var(--color-${f.risk === 'often' ? 'icon-red' : 'icon-orange'})`} : {}),
                      }}
                    >
                      {[...(here.get(f.path) ?? [])].map(id => <CrewAvatar key={id} id={id} name={who(id)} size={16} />)}
                      {nameOf(f.path)}
                    </button>
                  ))}
                </HStack>
              </VStack>
            </div>
          ))}
        </div>
        <svg style={css.lines} aria-hidden>
          {lines.map((l, i) => {
            const bend = Math.min(60, Math.abs(l.x2 - l.x1) / 3 + 12);
            return <path key={i} d={`M ${l.x1} ${l.y1} C ${l.x1} ${l.y1 + bend}, ${l.x2} ${l.y2 - bend}, ${l.x2} ${l.y2}`} fill="none" stroke="var(--color-accent)" strokeWidth={1.5} strokeDasharray={l.out ? undefined : '4 4'} />;
          })}
        </svg>
      </div>
      {file && lines.length > 0 && <Text type="supporting" color="secondary">Full line: this file uses it. Dashed: it uses this file.</Text>}
    </VStack>
  );
}

/** "## Stop" headings, with "File: path" lines pulled out. */
export function stopsOf(text: string): Array<{title: string; body: string; file?: string}> {
  const parts = text.split(/^#{1,3} +/m);
  const stops = parts.slice(1).map(p => {
    const [title, ...rest] = p.split('\n');
    const file = rest.map(l => l.match(/^\W*File:\**\s*`?([^`\s]+)`?/i)?.[1]).find(Boolean);
    return {title: title.trim(), body: rest.filter(l => !/^\W*File:/i.test(l)).join('\n').trim(), ...(file ? {file} : {})};
  });
  return stops.length ? stops.filter(s => s.title) : [{title: 'The project', body: text.trim()}];
}

const TOUR_PROMPT = 'Write a short guided tour of this project for a friend who has never seen it: what it does, how it is put together, where to start, and what to watch out for. Read the project first, then save the tour with the crewsync write_tour tool. Do not change any files.';

function TourView({state, myId, canSend, send, onOpen, onAi}: Props) {
  const [at, setAt] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const tour = state?.extras?.tour;
  const stops = useMemo(() => (tour ? stopsOf(tour.text) : []), [tour]);
  useEffect(() => setAt(0), [tour?.at]);
  const write = async () => {
    const r = await window.crewsync.feedAi('mine', TOUR_PROMPT);
    if (!r.ok) return setNote(r.error ?? 'Your AI could not be reached');
    setNote('Your AI is reading the project. The tour appears here when it is done.');
    onAi('Your AI is writing the project tour');
  };
  if (!state || !myId) return <Text color="secondary">Join a room first. The tour is shared with everyone in it.</Text>;
  const s = stops[Math.min(at, stops.length - 1)];
  return (
    <VStack gap={4} style={{maxWidth: 720}}>
      {s ? (
        <VStack gap={4} style={{...css.group, padding: 'var(--spacing-6)'}}>
          <Text type="supporting" color="secondary">{`Stop ${at + 1} of ${stops.length}`}</Text>
          <Heading level={3}>{s.title}</Heading>
          <Markdown>{s.body}</Markdown>
          <HStack gap={2} wrap="wrap">
            <Button label="Back" size="sm" isDisabled={at === 0} onClick={() => setAt(at - 1)} />
            <Button label={at === stops.length - 1 ? 'Start over' : 'Next stop'} size="sm" variant="primary" onClick={() => setAt((at + 1) % stops.length)} />
            {s.file && onOpen && <Button label={`Open ${nameOf(s.file)}`} size="sm" variant="ghost" onClick={() => onOpen(s.file!)} />}
          </HStack>
        </VStack>
      ) : (
        <Text color="secondary">No tour yet. Your AI can read the project and write one: a few short stops that show a new friend around.</Text>
      )}
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button label={tour ? 'Write it again with my AI' : 'Write the tour with my AI'} size="sm" isDisabled={!canSend} onClick={() => void write()} />
        {tour && (tour.by === myId || state.host === myId) && <Button label="Remove" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'tour_clear'})} />}
        {tour && <Text type="supporting" color="secondary">{`Written by ${tour.by === myId ? 'your AI' : `${state.members.find(m => m.id === tour.by)?.name ?? 'someone'}'s AI`}, ${new Date(tour.at).toLocaleDateString()}`}</Text>}
      </HStack>
      {note && <Text type="supporting" color="secondary">{note}</Text>}
    </VStack>
  );
}

export default function ExplorePage(props: Props) {
  const [picked, setPage] = useState('map');
  const [laptop] = useLaptopSettings();
  const jump = useJump();
  useEffect(() => {
    if (jump?.kind === 'told') setPage('changes');
  }, [jump]);
  const hasChanges = !!laptop && (laptop.told || laptop.teachMe);
  const page = (picked === 'changes' && !hasChanges) || (picked === 'unused' && !laptop?.unused) || (picked === 'page' && !laptop?.projectPage) ? 'map' : picked;
  return (
    <VStack gap={4} padding={4}>
      <SegmentedControl label="Explore" value={page} onChange={setPage} size="sm">
        <SegmentedControlItem value="map" label="Map" />
        <SegmentedControlItem value="tour" label="Tour" />
        <SegmentedControlItem value="time" label="Timelapse" />
        {hasChanges && <SegmentedControlItem value="changes" label="What changed" />}
        {laptop?.unused && <SegmentedControlItem value="unused" label="Unused files" />}
        {laptop?.projectPage && <SegmentedControlItem value="page" label="Project page" />}
      </SegmentedControl>
      {page === 'map' && <MapView {...props} />}
      {page === 'tour' && <TourView {...props} />}
      {page === 'time' && <Timelapse />}
      {page === 'page' && <ProjectPage state={props.state} />}
      {page === 'changes' && <Changes {...props} />}
      {page === 'unused' && <UnusedFiles onOpen={props.onOpen} onAi={props.onAi} />}
    </VStack>
  );
}
