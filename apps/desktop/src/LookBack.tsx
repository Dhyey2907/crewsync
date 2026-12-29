// Side panel "Undo and look back": take back what your AI did, ask a teammate to, and the time machine.
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {Banner} from '@astryxdesign/core/Banner';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import type {ClientMessage, RoomState} from '@crewsync/shared';
import type {UndoResult, UndoTurn} from '../electron/undo';
import {clock, type Guard} from './useGuard';
import {editedFile} from './editedFile';

type Props = {state: RoomState | null; myId: string | undefined; canSend: boolean; send: (m: ClientMessage) => boolean; guard: Guard};

export default function LookBackPanel(props: Props) {
  if (!props.state || !props.guard.settings) return <Text color="secondary">Join or create a room first.</Text>;
  return (
    <VStack gap={5}>
      <MyAi {...props} state={props.state} />
      <TheirAi {...props} state={props.state} />
      <Divider />
      <TimePanel {...props} state={props.state} />
    </VStack>
  );
}

const fileWord = (n: number) => `${n} file${n === 1 ? '' : 's'}`;

function MyAi({guard}: Props) {
  const [ask, setAsk] = useState<{turn: UndoTurn; since: string[]} | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const turns = all ? guard.turns : guard.turns.slice(0, 5);
  const isAway = !!guard.time?.away;
  const done = (p: Promise<UndoResult>, turn: UndoTurn, word: string) =>
    void p.then(r => {
      setAsk(!r.ok && r.since.length && !r.error ? {turn, since: r.since} : null);
      setSaid(r.ok ? `${word} ${fileWord(r.done)}.${r.since.length ? ` Left alone: ${r.since.join(', ')}.` : ''}` : (r.error ?? null));
      guard.refresh();
    });
  const kinds = {changed: '', made: ' (new)', deleted: ' (deleted)'};
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">What your AI did</Text>
        <Text type="supporting" color="secondary">
          Undo puts the files back as they were before that request. If you share files, the crew gets the undo as a normal change.
        </Text>
      </VStack>
      {ask && (
        <Banner
          status="warning"
          title={`Changed again since: ${ask.since.join(', ')}`}
          description={
            <VStack gap={2}>
              <Text type="supporting">Undoing would take those later changes away too. They stay in a restore point.</Text>
              <HStack gap={2}>
                {ask.turn.files.some(f => f.state === 'ready') && <Button label="Undo the rest" size="sm" variant="primary" onClick={() => done(window.crewsync.guard.undoTurn(ask.turn.id, 'rest'), ask.turn, 'Undid')} />}
                <Button label="Undo anyway" size="sm" onClick={() => done(window.crewsync.guard.undoTurn(ask.turn.id, 'all'), ask.turn, 'Undid')} />
                <Button label="Cancel" size="sm" variant="ghost" onClick={() => setAsk(null)} />
              </HStack>
            </VStack>
          }
          collapsible={false}
        />
      )}
      {said && <Text color="secondary">{said}</Text>}
      {turns.length ? (
        <List density="compact">
          {turns.map(t => {
            const canUndo = t.files.some(f => f.state === 'ready' || f.state === 'since');
            return (
              <ListItem
                key={t.id}
                label={<Text>{t.text || 'A change by your AI'}</Text>}
                description={
                  <Text type="supporting" color="secondary">
                    {`${clock(t.at)} · ${t.files.slice(0, 3).map(f => f.path + kinds[f.kind]).join(', ')}${t.files.length > 3 ? ` and ${t.files.length - 3} more` : ''}${canUndo ? '' : t.canPutBack ? ' · undone' : ' · nothing left to undo'}`}
                  </Text>
                }
                endContent={
                  canUndo ? (
                    <Button label="Undo" size="sm" isDisabled={isAway} onClick={() => done(window.crewsync.guard.undoTurn(t.id, 'ask'), t, 'Undid')} />
                  ) : t.canPutBack ? (
                    <Button label="Put back" size="sm" variant="ghost" isDisabled={isAway} onClick={() => done(window.crewsync.guard.putBack(t.id), t, 'Put back')} />
                  ) : undefined
                }
              />
            );
          })}
        </List>
      ) : (
        <Text color="secondary">Nothing to undo yet.</Text>
      )}
      {guard.turns.length > 5 && (
        <HStack gap={2}>
          <Button label={all ? 'Show fewer' : 'Show older'} size="sm" variant="ghost" onClick={() => setAll(!all)} />
        </HStack>
      )}
      <Switch
        label="Keep versions so I can undo"
        description="On this laptop only. Files a script or program changes by itself are not covered; the time machine has those."
        value={guard.settings!.undo}
        onChange={v => guard.set({undo: v})}
      />
    </VStack>
  );
}

function TheirAi({state, myId, canSend, send}: Props & {state: RoomState}) {
  const rows = [...state.log]
    .reverse()
    .map(l => ({l, path: editedFile(l.text)}))
    .filter((x): x is {l: (typeof state.log)[number]; path: string} => !!x.path && x.l.by !== myId && state.members.some(m => m.id === x.l.by && !m.hasLeft))
    .slice(0, 5);
  if (!rows.length) return null;
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'someone';
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">What their AIs did</Text>
        <Text type="supporting" color="secondary">
          You can ask; they decide.
        </Text>
      </VStack>
      <List density="compact">
        {rows.map(({l, path}) => {
          const asked = (state.undos ?? []).filter(u => u.from === myId && u.to === l.by && u.path === path && u.changedAt === l.at).pop();
          return (
            <ListItem
              key={l.id}
              label={<Text type="code">{path}</Text>}
              description={`${name(l.by)} · ${clock(l.at)}${asked ? ` · ${asked.status === 'open' ? 'asked' : asked.status === 'done' ? 'undone' : 'they kept it'}` : ''}`}
              endContent={asked ? undefined : <Button label="Ask to undo" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'undo_ask', to: l.by, path, changedAt: l.at})} />}
            />
          );
        })}
      </List>
    </VStack>
  );
}

function TimePanel({state, myId, guard}: Props & {state: RoomState}) {
  const t = guard.time;
  // Said while looking back or in the present; it goes once that changes, also through the notice above the tabs.
  const [said, setSaid] = useState<{text: string | null; away: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  if (!t) return null;
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? 'Someone'));
  const reachable = [...state.log].reverse().filter(l => t.oldest !== null && l.at + 1000 >= t.oldest);
  const shown = all ? reachable.slice(0, 40) : reachable.slice(0, 8);
  const go = (at: number) => {
    setBusy(true);
    void window.crewsync.guard.goTo(at).then(r => {
      setBusy(false);
      setSaid({away: r.ok, text: r.ok ? `${r.changed === 1 ? '1 file is as it was then.' : `${r.changed} files are as they were then.`}${r.left?.length ? ` Left as they are now: ${r.left.join(', ')}.` : ''}` : (r.error ?? null)});
      guard.refresh();
    });
  };
  const mb = (n: number) => `${n ? Math.max(0.1, n / 1_000_000).toFixed(1) : 0} MB`;
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">Time machine</Text>
        <Text type="supporting" color="secondary">
          See your copy of the project as it was at a moment in the room, then come back. The present is saved first. Your crew's copies don't change. Changes a few seconds apart can count as one moment.
        </Text>
      </VStack>
      {said?.text && said.away === !!t.away && <Text color="secondary">{said.text}</Text>}
      {t.problem && <Banner status="warning" title={t.problem} collapsible={false} />}
      {t.away ? (
        <HStack gap={2}>
          <Button label="Come back to now" size="sm" variant="primary" isDisabled={busy} onClick={() => {
            setBusy(true);
            void window.crewsync.guard.comeBack(false).then(r => {
              setBusy(false);
              setSaid({away: !r.ok, text: r.ok ? 'Back to now.' : (r.error ?? null)});
              guard.refresh();
            });
          }} />
        </HStack>
      ) : !t.on ? null : shown.length ? (
        <List density="compact">
          {shown.map(l => (
            <ListItem
              key={l.id}
              label={<Text>{`${name(l.by)} ${l.by === myId ? l.text.replace(/\btheir\b/g, 'your') : l.text}`}</Text>}
              description={clock(l.at, true)}
              endContent={<Button label="Look" size="sm" variant="ghost" isDisabled={busy} onClick={() => go(l.at)} />}
            />
          ))}
        </List>
      ) : (
        <Text color="secondary">Moments appear here once something happens in the room.</Text>
      )}
      {!t.away && t.on && reachable.length > 8 && (
        <HStack gap={2}>
          <Button label={all ? 'Show fewer' : 'Show older'} size="sm" variant="ghost" onClick={() => setAll(!all)} />
        </HStack>
      )}
      <Switch
        label="Keep snapshots for the time machine"
        description={`On this laptop only: ${fileCount(t.snapshots)}, ${mb(t.bytes)} of at most ${mb(t.limit)}. Leaves out Git's own folder, ignored files, .env and key files, and files over 2 MB.`}
        value={guard.settings!.timeMachine}
        isDisabled={!!t.away}
        onChange={v => guard.set({timeMachine: v})}
      />
      {!guard.settings!.timeMachine && t.snapshots > 0 && !t.away && (
        <HStack gap={2}>
          <Button label="Delete the snapshots" size="sm" variant="ghost" onClick={() => void window.crewsync.guard.clearTime().then(guard.refresh)} />
        </HStack>
      )}
    </VStack>
  );
}
const fileCount = (n: number) => `${n} snapshot${n === 1 ? '' : 's'}`;
