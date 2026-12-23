// Bug snapshots: put one together, see exactly what will be sent, send it; and look at the ones you got.
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Switch} from '@astryxdesign/core/Switch';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {List, ListItem} from '@astryxdesign/core/List';
import {Avatar} from '@astryxdesign/core/Avatar';
import type {BugSnapshot, Member} from '@crewsync/shared';
import type {SavedSnapshot, SnapshotDraft} from '../../electron/quality/snapshots';
import {terminalText} from '../Terminal';

const TERMINAL_LINES = 120;

/** Everything in a snapshot, as it is. Used before sending and by the receiver, so both see the same. */
function Contents({s}: {s: BugSnapshot}) {
  return (
    <VStack gap={3}>
      <CodeBlock code={s.error || '(nothing written)'} title="What goes wrong" isWrapped maxHeight={200} hasLineNumbers={false} hasLanguageLabel={false} />
      {s.steps && <CodeBlock code={s.steps} title="Steps" isWrapped maxHeight={200} hasLineNumbers={false} hasLanguageLabel={false} />}
      {s.terminal && <CodeBlock code={s.terminal} title="Recent terminal output" maxHeight={240} hasLineNumbers={false} hasLanguageLabel={false} />}
      {s.files.map(f => (
        <CodeBlock key={f.path} code={f.text} title={f.path} maxHeight={260} />
      ))}
    </VStack>
  );
}

export function SendSnapshotButton({people, suggestedError, isDisabled}: {people: Member[]; suggestedError: string; isDisabled: boolean}) {
  const [isOpen, setIsOpen] = useState(false);
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const [steps, setSteps] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [all, setAll] = useState<string[]>([]);
  const [withTerminal, setWithTerminal] = useState(true);
  const [draft, setDraft] = useState<SnapshotDraft | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const online = people.filter(m => m.online);
  const toName = people.find(m => m.id === to)?.name ?? 'them';

  const open = () => {
    setDraft(null);
    setResult(null);
    setError(suggestedError);
    setSteps('');
    setFiles([]);
    setTo(online[0]?.id ?? '');
    setIsOpen(true);
    void window.crewsync.projectFiles().then(setAll);
  };
  const look = async () => {
    setResult(null);
    const terminal = withTerminal ? (terminalText.get('mine')?.(TERMINAL_LINES) ?? '') : '';
    setDraft(await window.crewsync.quality.prepareSnapshot({error, steps, files, terminal}));
  };
  const sendIt = async () => {
    if (!draft) return;
    setSending(true);
    setResult(null);
    const r = await window.crewsync.quality.sendSnapshot(draft.id, to);
    setSending(false);
    if (r.ok) setIsOpen(false);
    setResult(r.ok ? `${toName} has your snapshot.` : `It didn't arrive: ${r.why}.`);
  };

  return (
    <>
      <HStack gap={3} vAlign="center">
        <Button label="Send a bug snapshot" size="sm" isDisabled={isDisabled || !online.length} onClick={open} />
        {!isOpen && result && <Text color="secondary">{result}</Text>}
        {!online.length && <Text color="secondary">Nobody else is online to send one to.</Text>}
      </HStack>
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={820} padding={6} purpose="form">
        {draft ? (
          <VStack gap={4}>
            <Heading level={3}>{`This is exactly what ${toName} gets`}</Heading>
            <Text color="secondary">
              In your text and the terminal output, keys, passwords, values from your .env file and your user folder were blanked out where CrewSync found them.
              Files go exactly as shown. Read it through: only you know what else is private.
            </Text>
            {draft.leftOut.length > 0 && (
              <Banner status="warning" collapsible={false} title="Left out" description={draft.leftOut.map(f => `${f.path} (${f.why})`).join(', ')} />
            )}
            <Contents s={draft.snapshot} />
            {result && <Text>{result}</Text>}
            <HStack gap={2}>
              <Button label={sending ? 'Sending…' : `Send to ${toName}`} variant="primary" isDisabled={sending} onClick={() => void sendIt()} />
              <Button label="Change something" isDisabled={sending} onClick={() => setDraft(null)} />
              <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
            </HStack>
          </VStack>
        ) : (
          <VStack gap={4}>
            <Heading level={3}>Send a bug snapshot</Heading>
            <Text color="secondary">What a teammate needs to see your bug. It goes to one person and lands in a separate folder, not in their project.</Text>
            <Selector label="Who should look" value={to} onChange={v => setTo(v ?? '')} options={online.map(m => ({value: m.id, label: m.name}))} />
            <TextArea label="What goes wrong" description="The error message, or what you see." value={error} onChange={setError} rows={4} />
            <TextArea label="Steps to see it" isOptional value={steps} onChange={setSteps} rows={3} />
            <MultiSelector
              label="Files"
              description="Up to 20 text files, 2 MB together. Files that are never shared stay out."
              placeholder="Pick files"
              hasSearch
              value={files}
              onChange={v => setFiles(v)}
              options={all.map(p => ({value: p, label: p}))}
            />
            <Switch label="Include my recent terminal output" description={`The last ${TERMINAL_LINES} lines of your CrewSync terminal.`} value={withTerminal} onChange={setWithTerminal} />
            <HStack gap={2}>
              <Button label="Look at it first" variant="primary" isDisabled={!error.trim() || !to} onClick={() => void look()} />
              <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </>
  );
}

export function ReceivedSnapshots({list}: {list: SavedSnapshot[]}) {
  const [open, setOpen] = useState<{info: SavedSnapshot; snapshot: BugSnapshot; folder: string} | null>(null);
  if (!list.length) return null;
  return (
    <>
      <List density="compact">
        {list.map(s => (
          <ListItem
            key={s.id}
            startContent={<Avatar name={s.fromName} size="sm" tooltip={false} />}
            label={<Text weight={s.seen ? undefined : 'semibold'}>{`${s.fromName}: ${s.error.split('\n')[0].slice(0, 90) || 'a bug'}`}</Text>}
            description={
              <Text type="supporting" color="secondary">
                {`${new Date(s.at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})} · ${s.files.length} file${s.files.length === 1 ? '' : 's'}${s.seen ? '' : ' · new'}`}
              </Text>
            }
            endContent={<Button label="Look at it" size="sm" onClick={() => void window.crewsync.quality.openSnapshot(s.id).then(setOpen)} />}
          />
        ))}
      </List>
      <Dialog isOpen={!!open} onOpenChange={o => !o && setOpen(null)} width={820} padding={6}>
        {open && (
          <VStack gap={4}>
            <Heading level={3}>{`${open.info.fromName}'s bug`}</Heading>
            <Text color="secondary">
              These are their files, in a folder of their own. Your project is untouched, and nothing here runs by itself. Only run it if you trust it.
            </Text>
            <Contents s={open.snapshot} />
            <Text type="code" color="secondary">
              {open.folder}
            </Text>
            <HStack gap={2}>
              <Button label="Open the folder" variant="primary" onClick={() => void window.crewsync.quality.showSnapshotFolder(open.info.id)} />
              <Button label="Close" onClick={() => setOpen(null)} />
              <Button
                label="Delete"
                variant="ghost"
                onClick={() => {
                  void window.crewsync.quality.removeSnapshot(open.info.id);
                  setOpen(null);
                }}
              />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </>
  );
}
