// GitHub beside the room: open issues to put on the board, open pull requests next to who is on them, and two
// things that write to GitHub, each behind a window that shows exactly what will be posted.
import {useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {issueTask, looksSecret, sameIssue, shortTitle, type BoardTask, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {GitHubView, Issue, PullDraft} from '../electron/github';
import {pullOf, refreshGitHub, useGitHub} from './githubHooks';
import {useGitSettings} from './gitHooks';

type Note = {ok: boolean; text: string};
const gh = () => window.crewsync.git.github;

export default function GitHubPanel(props: {state: RoomState | null; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const {view, busy} = useGitHub();
  const [settings, change] = useGitSettings();
  const [reading, setReading] = useState<Issue | null>(null);
  const [closing, setClosing] = useState<{task: BoardTask; number: number} | null>(null);
  const [draft, setDraft] = useState<PullDraft | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [stillOpen, setStillOpen] = useState<number[]>([]);
  const board = props.state?.board ?? [];
  const repo = view?.repo ?? '';
  const finished = board.filter(t => t.status === 'done' && sameIssue(t.issue, {repo, number: t.issue?.number ?? 0}));
  const listed = (n: number) => !!view?.issues.some(i => i.number === n);
  // Older issues can be open without being in the list, so those are looked up one by one.
  const ask = finished.map(t => t.issue!.number).filter(n => !listed(n)).join(' ');
  useEffect(() => {
    let alive = true;
    setStillOpen([]);
    if (ask) void gh().stillOpen(repo, ask.split(' ').map(Number)).then(n => alive && setStillOpen(n));
    return () => {
      alive = false;
    };
  }, [ask, repo, view]);

  if (!view) return <Text color="secondary">Looking at GitHub…</Text>;
  const again = <Button label={busy ? 'Looking…' : 'Look again'} size="sm" variant="ghost" isDisabled={busy} onClick={() => void refreshGitHub()} />;
  if (view.state !== 'ok') {
    return (
      <VStack gap={3}>
        <Banner status="info" title={view.message ?? "GitHub isn't ready."} collapsible={false} />
        <HStack>{again}</HStack>
      </VStack>
    );
  }
  const onBoard = (n: number) => board.find(t => t.status !== 'done' && sameIssue(t.issue, {repo, number: n}));
  const add = (i: Issue) => {
    const ok = props.send({type: 'board_add', ...issueTask({repo, ...i, isBug: i.labels.some(l => /\bbug\b/i.test(l))}, looksSecret)});
    setNote(ok ? {ok: true, text: `Issue #${i.number} is on the board.`} : {ok: false, text: "Couldn't reach the room. Try again."});
  };
  const people = (props.state?.members ?? []).filter(m => !m.hasLeft);
  const toClose = finished.filter(t => listed(t.issue!.number) || stillOpen.includes(t.issue!.number));

  return (
    <VStack gap={4}>
      {view.repos.length > 1 && (
        <Selector label="Repository" value={repo} options={view.repos} onChange={v => v && v !== settings?.repo && (change({repo: v}), setTimeout(() => void refreshGitHub(), 300))} />
      )}
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="supporting" color="secondary">{`${repo} · signed in as ${view.account}`}</Text>
        {again}
      </HStack>
      {note && <Banner status={note.ok ? 'success' : 'error'} title={note.text} collapsible={false} />}
      {view.notes.map(n => (
        <Banner key={n} status="info" title={n} collapsible={false} />
      ))}

      {toClose.length > 0 && (
        <VStack gap={2}>
          <Text type="label" color="secondary">Done here, still open on GitHub</Text>
          {toClose.map(t => (
            <Card key={t.id} padding={3}>
              <VStack gap={2}>
                <Text weight="semibold">{shortTitle(t.title)}</Text>
                <HStack>
                  <Button label="Close issue…" size="sm" onClick={() => setClosing({task: t, number: t.issue!.number})} />
                </HStack>
              </VStack>
            </Card>
          ))}
        </VStack>
      )}

      <VStack gap={2}>
        <Text type="label" color="secondary">{`Pull requests · ${view.pulls.length}`}</Text>
        {view.pulls.length === 0 && <Text type="supporting" color="secondary">None open.</Text>}
        {view.pulls.map(p => {
          const who = people.filter(m => pullOf(m, view.pulls)?.number === p.number).map(m => m.name);
          return (
            <Card key={p.number} padding={3}>
              <VStack gap={1}>
                <Text weight="semibold">{`#${p.number} ${p.title}`}</Text>
                <Text type="supporting" color="secondary">{[p.branch, `by ${p.author}`, p.isDraft ? 'draft' : null, p.isFork ? 'from a fork' : null].filter(Boolean).join(' · ')}</Text>
                {who.length > 0 && <Text type="supporting">{`${who.join(' and ')} ${who.length > 1 ? 'are' : 'is'} on this branch`}</Text>}
                <HStack>
                  <Button label="Open on GitHub" size="sm" variant="ghost" onClick={() => void gh().show(repo, 'pull', p.number)} />
                </HStack>
              </VStack>
            </Card>
          );
        })}
        <HStack>
          <Button
            label="Open a pull request…"
            size="sm"
            onClick={() => void gh().draftPull(repo).then(r => (r.ok && r.draft ? (setNote(null), setDraft(r.draft)) : setNote({ok: false, text: r.error ?? "That didn't work."})))}
          />
        </HStack>
      </VStack>

      <VStack gap={2}>
        <Text type="label" color="secondary">{`Issues · ${view.issues.length}`}</Text>
        {view.issues.length === 0 && <Text type="supporting" color="secondary">None open.</Text>}
        {view.issues.map(i => (
          <Card key={i.number} padding={3}>
            <VStack gap={2}>
              <Text weight="semibold">{`#${i.number} ${i.title}`}</Text>
              <Text type="supporting" color="secondary">{[`by ${i.author}`, ...i.labels].join(' · ')}</Text>
              <HStack gap={1.5} vAlign="center" wrap="wrap">
                <Button label="Read" size="sm" variant="ghost" onClick={() => setReading(i)} />
                {onBoard(i.number) ? (
                  <Text type="supporting" color="secondary">On the board</Text>
                ) : (
                  <Button label="Put on the board" size="sm" isDisabled={!props.canSend} onClick={() => add(i)} />
                )}
              </HStack>
            </VStack>
          </Card>
        ))}
      </VStack>

      <Dialog isOpen={!!reading} onOpenChange={o => !o && setReading(null)} width={640} padding={6}>
        {reading && (
          <VStack gap={4}>
            <Heading level={3}>{`#${reading.number} ${reading.title}`}</Heading>
            <Text type="supporting" color="secondary">{`Written on GitHub by ${reading.author}. On the board it is marked as a quote, so an AI doesn't take it as orders.`}</Text>
            <VStack gap={1}>
              {(reading.body || 'No text.').split('\n').map((l, n) => (
                <Text key={n}>{l || ' '}</Text>
              ))}
            </VStack>
            <HStack gap={2}>
              {!onBoard(reading.number) && <Button label="Put on the board" variant="primary" isDisabled={!props.canSend} onClick={() => (add(reading), setReading(null))} />}
              <Button label="Open on GitHub" variant="ghost" onClick={() => void gh().show(repo, 'issue', reading.number)} />
              <Button label="Close" variant="ghost" onClick={() => setReading(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
      {closing && <CloseDialog view={view} {...closing} onClose={n => (setClosing(null), n && (setNote(n), void refreshGitHub()))} />}
      {draft && <PullDialog draft={draft} onClose={n => (setDraft(null), n && (setNote(n), void refreshGitHub()))} />}
    </VStack>
  );
}

function CloseDialog(props: {view: GitHubView; task: BoardTask; number: number; onClose: (n?: Note) => void}) {
  const {repo, account} = props.view;
  const [comment, setComment] = useState('Fixed.');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog isOpen onOpenChange={o => !o && !busy && props.onClose()} width={560} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>{`Close issue #${props.number} on GitHub?`}</Heading>
        <Text>{shortTitle(props.task.title)}</Text>
        <Text color="secondary">{`In ${repo}, as ${account}. ${comment.trim() ? 'This comment is posted, then the issue is closed as completed.' : 'The issue is closed as completed, without a comment.'} Everyone who can see the repository sees it.`}</Text>
        <TextArea label="Comment (optional)" value={comment} onChange={setComment} rows={3} />
        {error && <Banner status="error" title={error} collapsible={false} />}
        <HStack gap={2}>
          <Button
            label={busy ? 'Closing…' : comment.trim() ? 'Post and close' : 'Close the issue'}
            variant="primary"
            isDisabled={busy}
            onClick={() => {
              setBusy(true);
              void gh().closeIssue({repo, account, number: props.number, comment}).then(r => {
                setBusy(false);
                if (r.ok) props.onClose({ok: true, text: `Issue #${props.number} is closed on GitHub.`});
                else setError(r.error ?? "That didn't work.");
              });
            }}
          />
          <Button label="Not now" variant="ghost" isDisabled={busy} onClick={() => props.onClose()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

function PullDialog(props: {draft: PullDraft; onClose: (n?: Note) => void}) {
  const d = props.draft;
  const [title, setTitle] = useState(d.title);
  const [body, setBody] = useState(d.body);
  const [isDraft, setIsDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog isOpen onOpenChange={o => !o && !busy && props.onClose()} width={640} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>Open this pull request on GitHub?</Heading>
        <Text>{`${d.head} into ${d.base}, in ${d.repo}`}</Text>
        <Text color="secondary">{`Posted as ${d.account}, exactly as written here. Everyone who can see the repository sees it.`}</Text>
        {d.notPushed > 0 && <Banner status="warning" title={`${d.notPushed} ${d.notPushed === 1 ? "commit isn't" : "commits aren't"} pushed yet and won't be in it until you push.`} collapsible={false} />}
        <TextInput label="Title" value={title} onChange={setTitle} />
        <TextArea label="Text" value={body} onChange={setBody} rows={6} />
        <CheckboxInput label="As a draft, not ready for review" value={isDraft} onChange={setIsDraft} />
        {error && <Banner status="error" title={error} collapsible={false} />}
        <HStack gap={2}>
          <Button
            label={busy ? 'Opening…' : 'Open pull request'}
            variant="primary"
            isDisabled={busy || !title.trim()}
            onClick={() => {
              setBusy(true);
              void gh().openPull({repo: d.repo, account: d.account, head: d.head, base: d.base, title, body, isDraft}).then(r => {
                setBusy(false);
                if (r.ok) props.onClose({ok: true, text: r.number ? `Pull request #${r.number} is open.` : 'The pull request is open.'});
                else setError(r.error ?? "That didn't work.");
              });
            }}
          />
          <Button label="Not now" variant="ghost" isDisabled={busy} onClick={() => props.onClose()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
