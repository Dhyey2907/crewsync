// What needs an answer now, shown above every tab: a protected change waiting for the host, its answer,
// new rules, a request to undo something, and "you are looking back in time".
import {popUp} from './notify';
import {useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import type {ClientMessage, RoomState} from '@crewsync/shared';
import {aiAlertsOn} from './Together';
import {clock, type Guard} from './useGuard';

const names = (paths: string[]) => (paths.length > 3 ? `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more` : paths.join(', '));

function notify(title: string, body: string) {
  if (!aiAlertsOn()) return;
  popUp(title, {body});
}

export default function GuardrailNotices(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  guard: Guard;
  onReadRules: () => void;
  onSay: (text: string) => void;
}) {
  const {state, myId, canSend, send, guard} = props;
  const [closed, setClosed] = useState<string[]>([]);
  const [since, setSince] = useState<string[]>([]);
  const close = (id: string) => setClosed(c => [...c, id]);
  const isHost = !!myId && state?.host === myId;
  const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? 'someone';

  const open = isHost ? (state?.access ?? []).filter(r => r.status === 'open') : [];
  const answered = (state?.access ?? []).filter(r => r.by === myId && r.status !== 'open' && r.status !== 'used' && Date.now() - (r.answeredAt ?? 0) < 10 * 60_000 && !closed.includes(r.id)).slice(-1);
  const undos = (state?.undos ?? []).filter(u => u.to === myId && u.status === 'open');

  // One desktop notice for each new question.
  const told = useRef(new Set<string>());
  const waiting = [...open.map(r => r.id), ...undos.map(u => u.id)].join();
  useEffect(() => {
    for (const r of open) {
      if (told.current.has(r.id)) continue;
      told.current.add(r.id);
      notify('An AI needs your OK', `${r.by === myId ? 'Your' : `${name(r.by)}'s`} AI wants to change ${names(r.paths)}.`);
    }
    for (const u of undos) {
      if (told.current.has(u.id)) continue;
      told.current.add(u.id);
      notify('Undo a change?', `${name(u.from)} asks you to undo your AI's change to ${u.path}.`);
    }
  }, [waiting]);

  const rules = state?.rules;
  const unseen = !!rules && !!guard.settings && rules.at > guard.settings.rulesSeen;
  useEffect(() => {
    if (unseen && rules!.by === myId) guard.set({rulesSeen: rules!.at}); // you wrote them
  }, [unseen, rules?.at]);

  const away = guard.time?.away;
  const [busy, setBusy] = useState(false);
  const back = (keep: boolean) => {
    setBusy(true);
    void window.crewsync.guard.comeBack(keep).then(r => {
      setBusy(false);
      guard.refresh();
      props.onSay(!r.ok ? (r.error ?? 'Could not come back') : r.saved ? 'Back to now. What you changed meanwhile is in a restore point, under File sharing.' : keep ? 'That version is now the current one' : 'Back to now');
    });
  };
  const answerUndo = (u: {id: string; path: string; changedAt: number}, mode: 'ask' | 'all') =>
    void window.crewsync.guard.undoFor(u.path, u.changedAt, mode).then(r => {
      if (r.ok) send({type: 'undo_answer', id: u.id, done: true});
      else if (r.since.length && mode === 'ask') setSince(s => [...s, u.id]);
      else props.onSay(r.error ?? 'Could not undo it');
      guard.refresh();
    });

  const showRules = unseen && rules!.by !== myId;
  if (!away && !open.length && !answered.length && !undos.length && !showRules && !guard.leftovers.length) return null;
  return (
    <VStack gap={2} padding={3}>
      {away && (
        <Banner
          status="warning"
          title={`You are looking at the project as it was at ${clock(away.to, true)}`}
          description="File sharing is off meanwhile, so nothing old goes to your crew. Your present version is saved."
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Keep this version" size="sm" isDisabled={busy} onClick={() => back(true)} />
              <Button label="Come back to now" size="sm" variant="primary" isDisabled={busy} onClick={() => back(false)} />
            </HStack>
          }
        />
      )}
      {open.map(r => (
        <Banner
          key={r.id}
          status="warning"
          title={`${r.by === myId ? 'Your' : `${name(r.by)}'s`} AI wants to change ${names(r.paths)}`}
          description={`Protected: ${names(r.folders)}. ${r.what === 'edit' ? 'It wants to edit the file.' : `It wants to ${r.what}`}`}
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="No" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'access_answer', id: r.id, answer: 'no'})} />
              <Button label="Allow for an hour" size="sm" isDisabled={!canSend} onClick={() => send({type: 'access_answer', id: r.id, answer: 'hour'})} />
              <Button label="Allow once" size="sm" variant="primary" isDisabled={!canSend} onClick={() => send({type: 'access_answer', id: r.id, answer: 'once'})} />
            </HStack>
          }
        />
      ))}
      {answered.map(r => (
        <Banner
          key={r.id}
          status={r.status === 'no' ? 'info' : 'success'}
          title={r.status === 'no' ? `The host said no to your AI changing ${names(r.paths)}` : `Your AI may change ${r.status === 'once' ? `${names(r.paths)} once` : `${names(r.folders)} for an hour`}`}
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Close" size="sm" variant="ghost" onClick={() => close(r.id)} />
              {r.status !== 'no' && (
                <Button
                  label="Tell my AI"
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    close(r.id);
                    // Fixed words only: nothing from the room is typed into the terminal.
                    void window.crewsync.feedAi('mine', 'CrewSync: the host allowed the protected change you asked for. Please try it again now.').then(x => props.onSay(x.ok ? 'Your AI knows' : (x.error ?? 'Could not reach your AI')));
                  }}
                />
              )}
            </HStack>
          }
        />
      ))}
      {undos.map(u => (
        <Banner
          key={u.id}
          status="info"
          title={`${name(u.from)} asks you to undo your AI's change to ${u.path}`}
          description={since.includes(u.id) ? 'The file was changed again after that. Undoing takes those later changes away too; they stay in a restore point.' : `From ${clock(u.changedAt)}.`}
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Keep it" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'undo_answer', id: u.id, done: false})} />
              <Button label={since.includes(u.id) ? 'Undo anyway' : 'Undo it'} size="sm" variant="primary" isDisabled={!canSend} onClick={() => answerUndo(u, since.includes(u.id) ? 'all' : 'ask')} />
            </HStack>
          }
        />
      ))}
      {guard.leftovers.length > 3 && (
        <Banner
          status="info"
          title={`${name(guard.leftovers[0].from)} deleted ${guard.leftovers.length} files`}
          description={`${guard.leftovers.slice(0, 4).map(l => l.path).join(', ')} and more. You still have your copies. Removing them saves a restore point first.`}
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Keep mine" size="sm" variant="ghost" onClick={() => void window.crewsync.guard.leftover('*', false).then(guard.refresh)} />
              <Button label="Remove mine too" size="sm" onClick={() => void window.crewsync.guard.leftover('*', true).then(guard.refresh)} />
            </HStack>
          }
        />
      )}
      {(guard.leftovers.length > 3 ? [] : guard.leftovers).map(l => (
        <Banner
          key={l.path}
          status="info"
          title={`${name(l.from)} deleted ${l.path}`}
          description="You still have your copy. Removing it saves a restore point first."
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Keep mine" size="sm" variant="ghost" onClick={() => void window.crewsync.guard.leftover(l.path, false).then(guard.refresh)} />
              <Button label="Remove mine too" size="sm" onClick={() => void window.crewsync.guard.leftover(l.path, true).then(guard.refresh)} />
            </HStack>
          }
        />
      ))}
      {showRules && (
        <Banner
          status="info"
          title={guard.settings!.rulesSeen ? `${name(rules!.by)} changed the room rules` : `This room has rules, written by ${name(rules!.by)}`}
          description={guard.settings!.followRules ? 'Your AI follows them. You can read them and switch that off for your own AI.' : 'Your AI does not follow them: you switched that off.'}
          collapsible={false}
          endContent={<Button label="Read the rules" size="sm" variant="primary" onClick={props.onReadRules} />}
        />
      )}
    </VStack>
  );
}
