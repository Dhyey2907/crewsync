// Older versions of any project file, and copies of a file or the whole project.
import {useCallback, useEffect, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {Switch} from '@astryxdesign/core/Switch';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {HistoryView, OldVersion} from '../electron/project-ipc';
import type {Version} from '../electron/history';
import CopyButton from './CopyButton';
import {useLaptopSettings} from './Look';
import {FolderChoice} from './ProjectsPage';

const when = (t: number) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  return d.toDateString() === new Date().toDateString() ? `Today, ${time}` : `${d.toLocaleDateString()}, ${time}`;
};

/** `path`: open on this file. Without it the person picks one, deleted files included. */
export function HistoryDialog({isOpen, path, onClose}: {isOpen: boolean; path?: string; onClose: () => void}) {
  const [view, setView] = useState<HistoryView>({isOn: true, files: []});
  const [file, setFile] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [old, setOld] = useState<OldVersion | null>(null);
  const [find, setFind] = useState('');
  const [said, setSaid] = useState<{ok: boolean; text: string} | null>(null);
  const load = useCallback(() => {
    void window.crewsync.saved.history().then(setView);
    if (file) void window.crewsync.saved.versions(file).then(setVersions);
  }, [file]);
  useEffect(() => {
    if (!isOpen) return;
    setFile(path ?? null);
    setSaid(null);
    setFind('');
  }, [isOpen, path]);
  useEffect(() => {
    setPicked(null);
    setVersions([]);
  }, [file]);
  useEffect(() => {
    if (!isOpen) return;
    load();
    return window.crewsync.saved.onChanged(load);
  }, [isOpen, load]);
  useEffect(() => {
    setOld(null);
    if (!file || !picked) return;
    let alive = true;
    void window.crewsync.saved.read(file, picked).then(v => alive && setOld(v));
    return () => {
      alive = false;
    };
  }, [file, picked, versions]);
  const isGone = view.files.find(f => f.path === file)?.isGone;
  const isNow = (v: Version) => v.hash === versions[0]?.hash && !isGone;
  const restore = async () => {
    if (!file || !picked) return;
    const r = await window.crewsync.saved.restore(file, picked);
    setSaid(r.ok ? {ok: true, text: `${file} is back as it was. The version it replaced is kept too.`} : {ok: false, text: r.error ?? 'Could not put it back'});
    if (r.ok) setPicked(null);
  };
  const shown = view.files.filter(f => f.path.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 200);
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={880} padding={6}>
      <VStack gap={4}>
        <HStack gap={2} vAlign="center">
          <StackItem size="fill" style={{minWidth: 0}}>
            <Heading level={3}>{file ? `Versions of ${file}` : 'File history'}</Heading>
          </StackItem>
          {file && !path && <Button label="All files" size="sm" onClick={() => setFile(null)} />}
          <Button label="Close" size="sm" variant="ghost" onClick={onClose} />
        </HStack>
        {!view.isOn && <Banner status="info" title="File history is switched off" description="New versions are not kept. You can switch it on in App settings." collapsible={false} />}
        {said && <Banner status={said.ok ? 'success' : 'warning'} title={said.text} collapsible={false} />}
        {!file ? (
          <>
            <TextInput label="Find a file" isLabelHidden placeholder="Find a file" value={find} onChange={setFind} />
            {shown.length ? (
              <StackItem style={{maxHeight: '55vh', overflowY: 'auto'}}>
                <List density="compact">
                  {shown.map(f => (
                    <ListItem
                      key={f.path}
                      label={f.path}
                      description={`${f.isGone ? 'Deleted. ' : ''}${f.versions === 1 ? '1 version' : `${f.versions} versions`}, last ${when(f.at)}`}
                      onClick={() => setFile(f.path)}
                    />
                  ))}
                </List>
              </StackItem>
            ) : (
              <EmptyState title="Nothing kept yet" description="Every file you, your AI or your crew change shows up here." />
            )}
          </>
        ) : (
          <HStack gap={4} vAlign="start">
            <StackItem style={{width: 240, flexShrink: 0, maxHeight: '55vh', overflowY: 'auto'}}>
              <List density="compact">
                {versions.map(v => (
                  <ListItem
                    key={v.since + v.hash}
                    label={when(v.at)}
                    description={isNow(v) ? 'As it is now' : `${v.size.toLocaleString()} characters`}
                    isSelected={picked === v.hash}
                    onClick={() => setPicked(v.hash)}
                  />
                ))}
              </List>
            </StackItem>
            <StackItem size="fill" style={{minWidth: 0}}>
              {!picked ? (
                <Text color="secondary">{versions.length > 1 || isGone ? 'Choose a version to see what is different.' : 'Only one version so far. Each change adds one.'}</Text>
              ) : old ? (
                <VStack gap={3}>
                  {old.text === null ? (
                    <Text color="secondary">This file isn't text, so there is nothing to show. You can still go back to it.</Text>
                  ) : old.patch ? (
                    <>
                      <Text type="supporting" color="secondary">
                        What changes if you go back
                      </Text>
                      <CodeBlock code={old.patch} isDiff title={file} maxHeight={380} />
                    </>
                  ) : (
                    <Text color="secondary">The same as the file is now.</Text>
                  )}
                  <HStack gap={2}>
                    <Button label="Go back to this version" variant="primary" isDisabled={old.text !== null && !old.patch} onClick={() => void restore()} />
                    {old.text !== null && <CopyButton text={old.text} label="Copy its text" />}
                  </HStack>
                </VStack>
              ) : (
                <Text color="secondary">Opening it…</Text>
              )}
            </StackItem>
          </HStack>
        )}
      </VStack>
    </Dialog>
  );
}

/** Under the project's files: older versions, and the whole project as one file. */
export function SaveTools() {
  const [isOpen, setIsOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const zip = async () => {
    setBusy(true);
    setSaid(null);
    const r = await window.crewsync.saved.zip();
    setBusy(false);
    if (r.ok) setSaid(`Saved ${r.count === 1 ? '1 file' : `${r.count} files`} in ${r.file}. Secrets and files in .gitignore were left out.`);
    else if (r.error) setSaid(r.error);
  };
  return (
    <VStack gap={2}>
      <HStack gap={2} wrap="wrap">
        <Button label="File history" size="sm" onClick={() => setIsOpen(true)} />
        <Button label={busy ? 'Saving…' : 'Save as zip…'} size="sm" isDisabled={busy} onClick={() => void zip()} />
      </HStack>
      {said && (
        <StackItem style={{overflowWrap: 'anywhere'}}>
          <Text type="supporting" color="secondary">
            {said}
          </Text>
        </StackItem>
      )}
      <HistoryDialog isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </VStack>
  );
}

export function SavingSettings() {
  const [s, change] = useLaptopSettings();
  const [suggested, setSuggested] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void window.crewsync.projects.page().then(p => setSuggested(p.suggested)), []);
  if (!s) return null;
  return (
    <VStack gap={4}>
      <FolderChoice
        folder={s.projectsFolder ?? suggested}
        description="Each new project gets its own folder here. Projects you already have stay where they are."
        onPick={d => void window.crewsync.projects.setFolder(d).then(r => setError(r.ok ? null : (r.error ?? null)))}
      />
      {error && <Text color="secondary">{error}</Text>}
      <Switch label="Save by itself" description="The editor saves a moment after you stop typing. Off: you press Save or Ctrl+S." value={s.autosave} onChange={v => change({autosave: v})} />
      <Switch
        label="Keep older versions of files"
        description="On this laptop only, for 60 days and up to 50 per file. Never for secrets or files in .gitignore."
        value={s.history}
        onChange={v => change({history: v})}
      />
      <HStack>
        <Button label="Forget all versions…" size="sm" variant="ghost" onClick={() => setIsAsking(true)} />
      </HStack>
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking} width={420} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Forget all older versions?</Heading>
          <Text>This is for the project that is open now. Your files stay as they are, but you can't go back to earlier versions.</Text>
          <HStack gap={2}>
            <Button label="Forget them" variant="destructive" onClick={() => void window.crewsync.saved.clear().then(() => setIsAsking(false))} />
            <Button label="Cancel" onClick={() => setIsAsking(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
