// All your projects in one window: open one, make one, or join a friend's with a code. Each has its own folder.
import {useCallback, useEffect, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Icon} from '@astryxdesign/core/Icon';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FolderIcon} from '@heroicons/react/24/outline';
import {isValidInviteCode, normalizeInviteCode, typedInviteCode} from '@crewsync/shared';
import {Selector} from '@astryxdesign/core/Selector';
import Templates from './Templates';
import {useLaptopSettings} from './Look';
import type {Template} from '../electron/templates';
import type {ProjectCard, ProjectsPage as Page} from '../electron/project-ipc';

const day = 86_400_000;
export function ago(at: number, now = Date.now()): string {
  const d = Math.floor((now - at) / day);
  if (!at) return '';
  return d < 1 ? 'Used today' : d < 2 ? 'Used yesterday' : d < 30 ? `Used ${d} days ago` : `Used ${new Date(at).toLocaleDateString()}`;
}

/** The end of the path says most; the start is the same for nearly all of them. */
export function shortPlace(dir: string): string {
  const parts = dir.split(/[\\/]/).filter(Boolean).slice(0, -1);
  const sep = dir.includes('\\') ? '\\' : '/';
  return parts.length > 3 ? ['…', ...parts.slice(-2)].join(sep) : parts.join(sep);
}

function line(p: ProjectCard): string {
  if (p.isOpen) return [p.isHere ? 'You are here' : p.needsYou ? 'Needs you' : 'Open', p.inRoom ? (p.online ? `${p.online} online` : 'nobody else online') : 'not in a room'].join(', ');
  return [ago(p.at), p.inRoom ? 'in a room' : 'not in a room'].filter(Boolean).join(', ');
}

/** Where new projects go, with a button to change it. Used on the welcome page, here and in the settings. */
export function FolderChoice({folder, onPick, description}: {folder: string; onPick: (dir: string) => void; description?: string}) {
  return (
    <VStack gap={1}>
      <Text type="label">Where your projects go</Text>
      {description && (
        <Text type="supporting" color="secondary">
          {description}
        </Text>
      )}
      <HStack gap={2} vAlign="center">
        <StackItem size="fill" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
          <Text type="code">{folder}</Text>
        </StackItem>
        <Button label="Open" size="sm" style={{flexShrink: 0}} onClick={() => void window.crewsync.projects.showFolder('projects')} />
        <Button label="Change…" size="sm" style={{flexShrink: 0}} onClick={() => void window.crewsync.projects.pickFolder().then(d => d && onPick(d))} />
      </HStack>
    </VStack>
  );
}

type Doing = 'new' | 'join' | 'templates' | null;
const EMPTY = '\n'; // no template can be called this

export default function ProjectsPage({isOpen, onClose, relay}: {isOpen: boolean; onClose: () => void; relay: string}) {
  const [page, setPage] = useState<Page | null>(null);
  const [find, setFind] = useState('');
  const [doing, setDoing] = useState<Doing>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [settings] = useLaptopSettings();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [from, setFrom] = useState(EMPTY);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => void window.crewsync.projects.page().then(setPage), []);
  useEffect(() => {
    if (!isOpen) return;
    setDoing(null);
    setError(null);
    setFind('');
    load();
    return window.crewsync.projects.onChanged(load);
  }, [isOpen, load]);
  if (!page) return null;

  const place = folder ?? page.folder ?? page.suggested;
  const invite = normalizeInviteCode(code);
  const ready = !!name.trim() && (doing === 'new' || isValidInviteCode(invite)) && !busy;
  const begin = (what: Doing, template = EMPTY) => {
    setDoing(what);
    setFrom(template);
    if (what === 'new') void window.crewsync.templates.list().then(setTemplates);
    setName('');
    setCode('');
    setError(null);
  };
  const open = (dir?: string) => void window.crewsync.projects.open(dir).then(r => r.ok && onClose());
  const make = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    let r = page.folder === place ? {ok: true} : await window.crewsync.projects.setFolder(place);
    if (r.ok) r = await window.crewsync.projects.make(name, doing === 'join' ? {relay, code: invite} : undefined, doing === 'new' && settings?.templates && from !== EMPTY ? from : undefined);
    setBusy(false);
    if (r.ok) onClose();
    else setError(('error' in r && (r.error as string)) || 'That did not work');
  };
  const shown = page.projects.filter(p => p.name.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => Number(b.isHere) - Number(a.isHere) || Number(b.isOpen) - Number(a.isOpen) || b.at - a.at);

  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={820} padding={6}>
      <VStack gap={5}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <Heading level={2}>{doing === 'new' ? 'New project' : doing === 'join' ? 'Join a project' : doing === 'templates' ? 'Templates' : 'Projects'}</Heading>
          </StackItem>
          {!doing && (
            <>
              {settings?.templates && <Button label="Templates" variant="ghost" onClick={() => begin('templates')} />}
              <Button label="This project's files" variant="ghost" onClick={() => void window.crewsync.projects.showFolder('project')} />
              <Button label="Open a folder…" variant="ghost" onClick={() => open()} />
              <Button label="Join with a code" onClick={() => begin('join')} />
              <Button label="New project" variant="primary" onClick={() => begin('new')} />
            </>
          )}
        </HStack>
        {doing === 'templates' ? (
          <Templates current={page.current.split(/[\\/]/).pop() ?? ''} onUse={t => begin('new', t)} onBack={() => begin(null)} />
        ) : doing ? (
          <VStack gap={5}>
            {doing === 'join' && <TextInput label="Invite code" value={code} onChange={v => setCode(c => typedInviteCode(v, c))} placeholder="ABCD-EFG-HJK" hasAutoFocus />}
            <TextInput
              label={doing === 'join' ? 'Name it on your laptop' : 'Project name'}
              description="It becomes a folder with this name, and everything of the project is saved in it."
              value={name}
              onChange={setName}
              onEnter={() => void make()}
              hasAutoFocus={doing === 'new'}
            />
            {doing === 'new' && settings?.templates && templates.length > 0 && (
              <Selector label="Start from" value={from} onChange={v => v && setFrom(v)} options={[{value: EMPTY, label: 'An empty folder'}, ...templates.map(t => ({value: t.name, label: t.name}))]} />
            )}
            <FolderChoice folder={place} onPick={setFolder} />
            {doing === 'join' && (
              <Text type="supporting" color="secondary">
                Your crew sees your name, tasks and terminal in this project, and files you save go to them. Secrets and files in .gitignore never do. You can change this in Room settings.
              </Text>
            )}
            {error && <Banner status="warning" title={error} collapsible={false} />}
            <HStack gap={2}>
              <Button label={busy ? 'One moment…' : doing === 'join' ? 'Join and open' : 'Make it'} variant="primary" isDisabled={!ready} onClick={() => void make()} />
              <Button label="Back" variant="ghost" onClick={() => begin(null)} />
            </HStack>
          </VStack>
        ) : (
          <>
            {page.projects.length > 6 && <TextInput label="Find a project" isLabelHidden placeholder="Find a project" value={find} onChange={setFind} />}
            {shown.length ? (
              <StackItem style={{maxHeight: '52vh', overflowY: 'auto'}}>
                <Grid columns={{minWidth: 230, max: 3, repeat: 'fill'}} gap={3}>
                  {shown.map(p => (
                    <ClickableCard key={p.dir} label={`Open ${p.name}`} padding={4} onClick={() => (p.isHere ? onClose() : open(p.dir))}>
                      <VStack gap={2}>
                        <HStack gap={2} vAlign="center">
                          <Icon icon={FolderIcon} size="sm" />
                          <StackItem size="fill" style={{minWidth: 0}}>
                            <Text weight="semibold" maxLines={1}>
                              {p.name}
                            </Text>
                          </StackItem>
                          {p.unread > 0 && <Badge label={String(p.unread)} />}
                        </HStack>
                        <HStack gap={1.5} vAlign="center">
                          {p.isOpen && <StatusDot variant={p.needsYou ? 'warning' : 'success'} label="" />}
                          <Text type="supporting" color="secondary" maxLines={1}>
                            {line(p)}
                          </Text>
                        </HStack>
                        <Text type="supporting" color="secondary" maxLines={1}>
                          {shortPlace(p.dir)}
                        </Text>
                      </VStack>
                    </ClickableCard>
                  ))}
                </Grid>
              </StackItem>
            ) : (
              <EmptyState title="No project with that name" description="Make a new one, or open a folder you already have." />
            )}
            <FolderChoice folder={page.folder ?? page.suggested} onPick={d => void window.crewsync.projects.setFolder(d).then(r => (r.ok ? load() : setError(r.error ?? null)))} />
            {error && <Banner status="warning" title={error} collapsible={false} />}
          </>
        )}
      </VStack>
    </Dialog>
  );
}
