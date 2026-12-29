// Files: share your saved changes, bring in your crew's, sort out conflicts, go back if needed.
import {useCallback, useEffect, useState} from 'react';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Switch} from '@astryxdesign/core/Switch';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Text';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import type {RoomState} from '@crewsync/shared';
import type {FilesView} from '../electron/files';
import MergeButton from './quality/MergeButton';

const OFF: FilesView = {enabled: false, auto: false, shared: 0, inbox: [], heldBack: [], restorePoints: []};

/** The file-sharing view from the main process, kept fresh. */
export function useFiles() {
  const [view, setView] = useState<FilesView>(OFF);
  const refresh = useCallback(() => void window.crewsync.files.view().then(setView), []);
  useEffect(() => {
    refresh();
    const off = window.crewsync.files.onChanged(refresh);
    return () => {
      off();
    };
  }, [refresh]);
  return {view, refresh};
}

const HOW_TO_FIX = 'Put keys and passwords in .env and read them from there, then save the file again.';

const when = (t: number) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

export default function FilesPanel(props: {view: FilesView; refresh: () => void; state: RoomState | null; inRoom: boolean; onChanged: () => void}) {
  const {view} = props;
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? 'someone';
  const ready = view.inbox.filter(e => e.status === 'ready');
  const conflicts = view.inbox.filter(e => e.status === 'conflict');
  const [showHeld, setShowHeld] = useState(false);
  const missing = view.heldBack.filter(h => h.isSurprise);
  const usual = view.heldBack.filter(h => !h.isSurprise);
  const [review, setReview] = useState<{id: string; path: string; from: string; patch: string; binary: boolean; isNew: boolean} | null>(null);
  const openReview = (id: string) => void window.crewsync.files.review(id).then(r => r && setReview({id, ...r}));
  const act = (p: Promise<unknown>) => void p.then(props.refresh);

  if (!props.inRoom) return <EmptyState title="No room to share with yet" description="Create a room or join one with an invite. After that you choose here whether files are shared." />;

  if (!view.enabled) {
    return (
      <VStack gap={3}>
        <Text weight="semibold">Share files with this room?</Text>
        <Text color="secondary">
          When you save a file, its new version goes to everyone in the room, and their changes come to you. No Git needed.
          The relay only passes files along; it does not keep them.
        </Text>
        <Text color="secondary">Never sent: .env and key files, anything in .gitignore, files over 2 MB, and files that look like they contain a key or password.</Text>
        <HStack gap={2}>
          <Button label="Share files" variant="primary" size="sm" onClick={() => act(window.crewsync.files.enable(true).then(props.onChanged))} />
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack gap={3}>
      <Switch
        label="Share files with this room"
        description={`${view.shared} files shared. Saving a file sends its new version.`}
        value={view.enabled}
        onChange={v => act(window.crewsync.files.enable(v).then(props.onChanged))}
      />
      <Switch
        label="Bring in changes automatically"
        description="Changes with no conflict come into your copy by themselves. A restore point is saved first."
        value={view.auto}
        onChange={v => act(window.crewsync.files.setAuto(v))}
      />
      <Divider />

      <HStack gap={2} vAlign="center">
        <Text type="label" color="secondary">
          Incoming
        </Text>
        {ready.length > 1 && (
          <Button label={`Bring all ${ready.length} in`} size="sm" variant="primary" onClick={() => act(window.crewsync.files.bringIn(ready.map(e => e.id)))} />
        )}
      </HStack>
      {view.inbox.length === 0 ? (
        <Text color="secondary">You're up to date.</Text>
      ) : (
        <List density="compact">
          {[...conflicts, ...ready].map(e =>
            e.status === 'conflict' ? (
              <ListItem
                key={e.id}
                label={<Text type="code">{e.path}</Text>}
                description={
                  <VStack gap={2}>
                    <Text type="supporting" color="secondary">
                      {name(e.from)} changed it and so did you. Merge both, or pick one. Your version is kept in a restore point.
                    </Text>
                    <HStack gap={2} wrap="wrap">
                      <MergeButton id={e.id} from={name(e.from)} onSaved={props.refresh} />
                      <Button label="Review" size="sm" variant="ghost" onClick={() => openReview(e.id)} />
                      <Button label="Take theirs" size="sm" onClick={() => act(window.crewsync.files.bringIn([e.id]))} />
                      <Button label="Keep mine" size="sm" variant="ghost" onClick={() => act(window.crewsync.files.keepMine(e.id))} />
                    </HStack>
                  </VStack>
                }
              />
            ) : (
              <ListItem
                key={e.id}
                label={<Text type="code">{e.path}</Text>}
                description={
                  <Text type="supporting" color="secondary">
                    {`From ${name(e.from)} · ${e.reason === 'catch-up' ? 'their copy' : 'new version'} · ${when(e.at)}`}
                  </Text>
                }
                endContent={
                  <HStack gap={1}>
                    <Button label="Review" size="sm" variant="ghost" onClick={() => openReview(e.id)} />
                    <Button label="Bring in" size="sm" onClick={() => act(window.crewsync.files.bringIn([e.id]))} />
                  </HStack>
                }
              />
            ),
          )}
        </List>
      )}
      {conflicts.length > 0 && <Badge label={`${conflicts.length} conflict${conflicts.length > 1 ? 's' : ''}`} variant="warning" />}
      <Dialog isOpen={!!review} onOpenChange={o => !o && setReview(null)} width={900} padding={6} purpose="form">
        {review && (
          <VStack gap={4}>
            <Heading level={3}>{`${name(review.from)}'s change to ${review.path}`}</Heading>
            <Text color="secondary">
              {review.isNew ? "A new file: you don't have it yet." : 'Lines starting with - are yours and would go; lines starting with + are theirs and would come in.'}
            </Text>
            {review.binary ? (
              <Text>This isn't a text file, so there is nothing to show line by line.</Text>
            ) : (
              <CodeBlock code={review.patch} isDiff title={review.path} maxHeight={480} hasLineNumbers={false} />
            )}
            <HStack gap={2}>
              <Button
                label="Bring it in"
                variant="primary"
                onClick={() => {
                  act(window.crewsync.files.bringIn([review.id]));
                  setReview(null);
                }}
              />
              <Button
                label="Say no, keep mine"
                onClick={() => {
                  act(window.crewsync.files.keepMine(review.id));
                  setReview(null);
                }}
              />
              <Button label="Decide later" variant="ghost" onClick={() => setReview(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>

      {missing.length > 0 && (
        <Banner
          status="warning"
          title={missing.length === 1 ? "Your crew doesn't have this file" : `Your crew doesn't have these ${missing.length} files`}
          description={
            <VStack gap={1}>
              {missing.slice(0, 8).map(h => (
                <Text key={h.path}>{`${h.path}: ${h.why}`}</Text>
              ))}
              {missing.length > 8 && <Text>{`and ${missing.length - 8} more`}</Text>}
              <Text color="secondary">{HOW_TO_FIX}</Text>
            </VStack>
          }
        />
      )}

      <Divider />
      <HStack gap={2} vAlign="center">
        <Text type="label" color="secondary">
          Never shared ({usual.length})
        </Text>
        {usual.length > 0 && <Button label={showHeld ? 'Hide' : 'Show'} size="sm" variant="ghost" onClick={() => setShowHeld(x => !x)} />}
      </HStack>
      {showHeld && (
        <List density="compact">
          {usual.map(h => (
            <ListItem key={h.path} label={<Text type="code">{h.path}</Text>} description={<Text type="supporting" color="secondary">{h.why}</Text>} />
          ))}
        </List>
      )}

      <Divider />
      <Text type="label" color="secondary">
        Restore points
      </Text>
      {view.restorePoints.length === 0 ? (
        <Text color="secondary">Saved by themselves before changes come in.</Text>
      ) : (
        <List density="compact">
          {view.restorePoints.slice(0, 8).map(r => (
            <ListItem
              key={r.id}
              label={<Text>{r.label}</Text>}
              description={<Text type="supporting" color="secondary">{`${when(r.at)} · ${r.files.map(f => f.path).join(', ').slice(0, 80)}`}</Text>}
              endContent={<Button label="Go back" size="sm" variant="ghost" onClick={() => act(window.crewsync.files.goBack(r.id))} />}
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

const seen = new Set<string>(); // "Got it" was pressed for these saves

/** One line on the Room tab when a file you saved did not go to your crew. */
export function HeldNotice({view, onOpen}: {view: FilesView; onOpen: () => void}) {
  const [, redraw] = useState(0);
  const news = view.heldBack.filter(h => h.isSurprise && h.at && !seen.has(`${h.path} ${h.at}`));
  if (!view.enabled || !news.length) return null;
  return (
    <HStack gap={3} vAlign="center" wrap="wrap" paddingInline={4} paddingBlockStart={3}>
      <Text>{news.length === 1 ? `${news[0].path} did not go to your crew: it ${news[0].why.replace(/^over/, 'is over')}.` : `${news.length} files you saved did not go to your crew.`}</Text>
      <Button label="See why" size="sm" variant="primary" onClick={onOpen} />
      <Button
        label="Got it"
        size="sm"
        variant="ghost"
        onClick={() => {
          for (const h of news) seen.add(`${h.path} ${h.at}`);
          redraw(n => n + 1);
        }}
      />
    </HStack>
  );
}

/** One line on the Room tab when changes are waiting. */
export function IncomingNotice({view, state, onOpen}: {view: FilesView; state: RoomState | null; onOpen: () => void}) {
  if (!view.enabled || view.inbox.length === 0) return null;
  const from = [...new Set(view.inbox.map(e => state?.members.find(m => m.id === e.from)?.name ?? 'someone'))].join(', ');
  const conflicts = view.inbox.filter(e => e.status === 'conflict').length;
  return (
    <HStack gap={3} vAlign="center" paddingInline={4} paddingBlockStart={3}>
      <Text>
        {from} changed {view.inbox.length} file{view.inbox.length > 1 ? 's' : ''}
        {conflicts ? `, ${conflicts} also changed by you` : ''}.
      </Text>
      <Button label="Review" size="sm" variant="primary" onClick={onOpen} />
    </HStack>
  );
}
