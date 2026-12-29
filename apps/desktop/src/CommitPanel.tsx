// Commit and push: see what changed, tick what goes in, get a message, commit. Pushing is its own step.
// Nothing here happens without a press of a button.
import {every} from './lowPower';
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {List, ListItem} from '@astryxdesign/core/List';
import {TextArea} from '@astryxdesign/core/TextArea';
import type {ChangedFile, GitView, PushPlan} from '../electron/git';
import type {GitSettings} from '../electron/git-ipc';

const KIND = {new: 'New', changed: 'Changed', removed: 'Removed', conflict: 'Conflict'} as const;
const fileName = (p: string) => p.slice(p.replace(/\/$/, '').lastIndexOf('/') + 1);

export function useGitView() {
  const [view, setView] = useState<GitView | null>(null);
  const refresh = useCallback(() => window.crewsync.git.view().then(setView), []);
  useEffect(() => {
    void refresh();
    const stop = every(10_000, () => void refresh());
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);
  return {view, refresh};
}

/** No repository yet: one button makes it. */
function StartRepository(props: {message?: string; refresh: () => Promise<void>}) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setIsBusy(true);
    const r = await window.crewsync.git.init();
    setError(r.ok ? null : (r.error ?? "That didn't work."));
    await props.refresh();
    setIsBusy(false);
  };
  return (
    <VStack gap={3}>
      <Text>{props.message}</Text>
      <Text color="secondary">
        A repository keeps every version you commit. It is made on this laptop only and nothing is uploaded. If the project has no .gitignore, one is added that leaves out your .env file.
      </Text>
      {error && <Banner status="error" title={error} />}
      <HStack gap={2}>
        <Button label="Make it a repository" variant="primary" size="sm" isDisabled={isBusy} onClick={() => void start()} />
      </HStack>
    </VStack>
  );
}

/** One file's change, line by line. */
export function DiffDialog(props: {path: string | null; onClose: () => void}) {
  const [diff, setDiff] = useState<{patch: string; isText: boolean} | null>(null);
  useEffect(() => {
    setDiff(null);
    if (props.path) void window.crewsync.git.diff(props.path).then(d => setDiff(d ?? {patch: '', isText: false}));
  }, [props.path]);
  return (
    <Dialog isOpen={!!props.path} onOpenChange={o => !o && props.onClose()} width={900} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>{props.path ?? ''}</Heading>
        {!diff ? (
          <Text color="secondary">Reading the change…</Text>
        ) : diff.isText ? (
          <CodeBlock code={diff.patch} isDiff title={props.path ?? ''} maxHeight={480} hasLineNumbers={false} />
        ) : (
          <Text>There is nothing to show line by line: it isn't a text file, it's very big, or the change is gone.</Text>
        )}
        <HStack>
          <Button label="Close" onClick={props.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export default function CommitPanel(props: {view: GitView | null; refresh: () => Promise<void>; settings: GitSettings}) {
  const {view, refresh, settings} = props;
  const [ticked, setTicked] = useState<string[]>([]);
  const [sure, setSure] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [note, setNote] = useState<{tone: 'success' | 'error' | 'info'; text: string} | null>(null);
  const [busy, setBusy] = useState<'message' | 'commit' | null>(null);
  const [asking, setAsking] = useState<ChangedFile | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [showKept, setShowKept] = useState(false);

  // Files start ticked when the list first opens; ones that turn up later (an AI may be working) don't
  // slip in by themselves. Doubtful ones always start unticked.
  const started = useRef(false);
  useEffect(() => {
    if (view?.state !== 'ok') return;
    const fine = view.files.filter(f => !f.refuse);
    if (!started.current) {
      started.current = true;
      setTicked(fine.filter(f => !f.warn).map(f => f.path));
    } else {
      setTicked(t => t.filter(p => fine.some(f => f.path === p && (!f.warn || sure.includes(p)))));
    }
  }, [view, sure]);

  if (!view) return <Text color="secondary">Looking at your repository…</Text>;
  if (view.state === 'no-repo') return <StartRepository message={view.message} refresh={refresh} />;
  if (view.state !== 'ok') return <Text color="secondary">{view.message}</Text>;

  const files = view.files.filter(f => !f.refuse);
  const kept = view.files.filter(f => f.refuse);
  const chosen = files.filter(f => ticked.includes(f.path));

  const tick = (next: string[]) => {
    const doubtful = files.find(f => f.warn && next.includes(f.path) && !ticked.includes(f.path) && !sure.includes(f.path));
    if (doubtful) setAsking(doubtful);
    else setTicked(next);
  };
  const write = async (useAi: boolean) => {
    setBusy('message');
    setNote(null);
    const r = await window.crewsync.git.message(chosen.map(f => f.path), useAi);
    if (r.text) setMessage(r.text);
    if (r.error) setNote({tone: 'info', text: r.error});
    setBusy(null);
  };
  const commit = async () => {
    setBusy('commit');
    setNote(null);
    const r = await window.crewsync.git.commit(chosen.map(f => ({path: f.path, stamp: f.stamp})), message, sure);
    await refresh(); // first, so Push never offers what was there before
    setBusy(null);
    if (r.ok) {
      setNote({tone: 'success', text: `Committed ${chosen.length === 1 ? '1 file' : `${chosen.length} files`} on this laptop (${r.commit}). Nothing was pushed.`});
      setMessage('');
      setSure([]);
    } else {
      setNote({tone: 'error', text: r.error ?? "That didn't work."});
    }
  };

  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        {[view.branch ? `On branch ${view.branch}` : 'Not on a branch', view.isInside ? `part of the repository ${view.root}` : null].filter(Boolean).join(' · ')}
      </Text>
      {view.cantCommit && <Banner status="warning" title="You can't commit right now" description={view.cantCommit} collapsible={false} />}
      {files.length === 0 ? (
        <Text color="secondary">Nothing to commit: every change is already in.</Text>
      ) : (
        <>
          <HStack gap={2} vAlign="center">
            <Text type="label" color="secondary">
              {`${chosen.length} of ${files.length} ticked`}
            </Text>
            <Button label="All" size="sm" variant="ghost" onClick={() => setTicked(files.filter(f => !f.warn || sure.includes(f.path)).map(f => f.path))} />
            <Button label="None" size="sm" variant="ghost" onClick={() => setTicked([])} />
          </HStack>
          <CheckboxList label="Files to commit" isLabelHidden value={ticked} onChange={tick} density="compact">
            {files.map(f => (
              <CheckboxListItem
                key={f.path}
                value={f.path}
                aria-label={f.path}
                label={<Text type="code">{fileName(f.path)}</Text>}
                description={
                  <Text type="supporting" color="secondary">
                    {[KIND[f.kind], f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : null, f.partlyStaged ? 'you staged part of it; all of it goes in' : null, f.warn ?? null].filter(Boolean).join(' · ')}
                  </Text>
                }
                endContent={<Button label="Look" aria-label={`Look at ${f.path}`} size="sm" variant="ghost" onClick={() => setLooking(f.path)} />}
              />
            ))}
          </CheckboxList>
          {view.more > 0 && <Text type="supporting" color="secondary">{`${view.more} more changed files aren't listed. Folders like node_modules belong in .gitignore.`}</Text>}
        </>
      )}
      {kept.length > 0 && (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center">
            <Text type="supporting" color="secondary">{`${kept.length} kept out`}</Text>
            <Button label={showKept ? 'Hide' : 'Why'} size="sm" variant="ghost" onClick={() => setShowKept(x => !x)} />
          </HStack>
          {showKept && (
            <List density="compact">
              {kept.map(f => (
                <ListItem key={f.path} label={<Text type="code">{f.path}</Text>} description={<Text type="supporting" color="secondary">{f.refuse}</Text>} />
              ))}
            </List>
          )}
        </VStack>
      )}
      {files.length > 0 && (
        <>
          <TextArea label="Message" value={message} onChange={setMessage} rows={3} placeholder="What does this change do?" />
          <HStack gap={2} wrap="wrap">
            <Button
              label={busy === 'message' ? 'Writing…' : settings.aiMessages ? 'Write it with my AI' : 'Suggest a message'}
              size="sm"
              isDisabled={!chosen.length || !!busy}
              onClick={() => void write(settings.aiMessages)}
            />
            <Button label={busy === 'commit' ? 'Committing…' : 'Commit'} size="sm" variant="primary" isDisabled={!chosen.length || !message.trim() || !!busy || !!view.cantCommit} onClick={() => void commit()} />
          </HStack>
          {!settings.aiMessages && (
            <Text type="supporting" color="secondary">
              Your own AI can write the message from the change. Switch it on in Room settings.
            </Text>
          )}
        </>
      )}
      {note && <Banner status={note.tone} title={note.text} collapsible={false} />}
      <Divider />
      <PushSection view={view} refresh={refresh} />
      <DiffDialog path={looking} onClose={() => setLooking(null)} />
      <Dialog isOpen={!!asking} onOpenChange={o => !o && setAsking(null)} width={480} padding={6}>
        {asking && (
          <VStack gap={4}>
            <Heading level={3}>{`Put ${fileName(asking.path)} in the commit?`}</Heading>
            <Text>{`${asking.warn}. Once it's pushed, other people can get it from the history even if you remove it later.`}</Text>
            <HStack gap={2}>
              <Button label="Leave it out" variant="primary" onClick={() => setAsking(null)} />
              <Button
                label="Look at it"
                onClick={() => {
                  setLooking(asking.path);
                  setAsking(null);
                }}
              />
              <Button
                label="Put it in"
                variant="ghost"
                onClick={() => {
                  setSure(s => [...s, asking.path]);
                  setTicked(t => [...t, asking.path]);
                  setAsking(null);
                }}
              />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}

function PushSection(props: {view: GitView; refresh: () => Promise<void>}) {
  const {view} = props;
  const [plan, setPlan] = useState<PushPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ok: boolean; text: string} | null>(null);
  const n = view.unpushed ?? 0;
  const waiting = !!view.push && (n > 0 || view.push.isNew);
  const push = async () => {
    if (!plan) return;
    setBusy(true);
    const r = await window.crewsync.git.push(plan);
    setBusy(false);
    setPlan(null);
    setNote({ok: r.ok, text: r.ok ? `Pushed to ${plan.remote}, branch ${plan.branch}.` : (r.error ?? "That didn't work.")});
    await props.refresh();
  };
  return (
    <VStack gap={2}>
      <Text type="label" color="secondary">
        Push
      </Text>
      {!view.push ? (
        <Text color="secondary">{view.cantPush}</Text>
      ) : (
        <>
          <Text>{n > 0 ? `${n === 1 ? '1 commit is' : `${n} commits are`} only on this laptop.` : view.push.isNew ? `Branch ${view.push.branch} isn't on ${view.push.remote} yet.` : 'Everything you committed is pushed.'}</Text>
          {view.behind > 0 && (
            <Text type="supporting" color="secondary">{`${view.push.remote} has ${view.behind === 1 ? '1 commit' : `${view.behind} commits`} you don't have. Run "git pull" in your terminal first.`}</Text>
          )}
          {waiting && (
            <>
              <Text type="supporting" color="secondary">{`Goes to ${view.push.remote} (${view.push.url}), branch ${view.push.branch}.`}</Text>
              <HStack>
                <Button label="Push…" size="sm" onClick={() => void window.crewsync.git.view().then(v => setPlan(v.push))} />
              </HStack>
            </>
          )}
        </>
      )}
      {note && <Banner status={note.ok ? 'success' : 'error'} title={note.text} collapsible={false} />}
      <Dialog isOpen={!!plan} onOpenChange={o => !o && !busy && setPlan(null)} width={560} padding={6}>
        {plan && (
          <VStack gap={4}>
            <Heading level={3}>{`Push to ${plan.remote}?`}</Heading>
            <Text>{`This sends your commits to ${plan.url}, branch ${plan.branch}${plan.isNew ? ' (a new branch there)' : ''}. Everyone who can see that repository can see them.`}</Text>
            {plan.secretFiles.length > 0 && (
              <Banner status="warning" title="There is a secret file in these commits" description={`${plan.secretFiles.join(', ')}. Once pushed, treat what is in it as known to others.`} collapsible={false} />
            )}
            {plan.commits.length > 0 && (
              <List density="compact">
                {plan.commits.map((c, i) => (
                  <ListItem key={i} label={<Text>{c}</Text>} />
                ))}
              </List>
            )}
            {n > plan.commits.length && <Text type="supporting" color="secondary">{`and ${n - plan.commits.length} older ones`}</Text>}
            <HStack gap={2}>
              <Button label={busy ? 'Pushing…' : `Push to ${plan.remote}/${plan.branch}`} variant="primary" isDisabled={busy} onClick={() => void push()} />
              <Button label="Not now" variant="ghost" isDisabled={busy} onClick={() => setPlan(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
