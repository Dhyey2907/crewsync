// Kicking off a project: your AI (or a ready-made template) proposes first tasks, notes and roles.
// It is only a proposal: you edit and tick it, and nothing goes to the room before you press Add.
import {useEffect, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {List, ListItem} from '@astryxdesign/core/List';
import {planMessages, ROLES, TEMPLATES, type ClientMessage, type NoteKind, type Plan, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {usePref} from './trackingPrefs';

type Send = (m: ClientMessage) => boolean;
type Room = {state: RoomState; myId: string; canSend: boolean; send: Send};

const noteKinds: Array<{value: NoteKind; label: string}> = [
  {value: 'decision', label: 'Decision'},
  {value: 'discovery', label: 'Discovery'},
  {value: 'dont-redo', label: "Don't redo"},
];
const count = (n: number, what: string) => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : null);
/** "3 tasks, 2 notes and 1 role" */
const sentence = (parts: Array<string | null>) => {
  const p = parts.filter(Boolean);
  return p.length > 1 ? `${p.slice(0, -1).join(', ')} and ${p.at(-1)}` : (p[0] ?? '');
};

/** The proposal, editable, each part with a tick. */
function PlanReview({plan, room, onDone, onBack}: {plan: Plan; room: Room; onDone: () => void; onBack?: () => void}) {
  const {state, myId, send} = room;
  const people = state.members.filter(m => !m.hasLeft && (m.id === myId || state.host === myId));
  const [tasks, setTasks] = useState(() => plan.tasks.map(t => ({...t, detail: t.detail ?? '', role: t.role ?? '', on: true})));
  const [notes, setNotes] = useState(() => plan.notes.map(n => ({...n, on: true})));
  const [roles, setRoles] = useState<Record<string, string>>(() =>
    Object.fromEntries(people.map(m => [m.id, plan.roles.find(r => r.person.trim().toLowerCase() === m.name.trim().toLowerCase())?.role ?? ''])),
  );
  const [failed, setFailed] = useState(false);
  const edit = <T,>(set: (f: (all: T[]) => T[]) => void, i: number, change: Partial<T>) => set(all => all.map((x, j) => (j === i ? {...x, ...change} : x)));

  const picked = {
    tasks: tasks.filter(t => t.on && t.title.trim()).map(t => ({kind: t.kind, title: t.title.trim(), detail: t.detail.trim() || undefined, role: t.role || undefined})),
    notes: notes.filter(n => n.on && n.text.trim()).map(n => ({kind: n.kind, text: n.text.trim()})),
    roles: people.filter(m => roles[m.id] && roles[m.id] !== m.role).map(m => ({member: m.id, role: roles[m.id]})),
  };
  const secret = [...picked.tasks.map(t => `${t.title}\n${t.detail ?? ''}`), ...picked.notes.map(n => n.text)].map(looksSecret).find(Boolean);
  const what = sentence([count(picked.tasks.length, 'task'), count(picked.notes.length, 'note'), count(picked.roles.length, 'role')]);
  const add = () => {
    for (const m of planMessages(picked, myId)) {
      // The connection dropped: keep the dialog and untick nothing, so the person can see what happened.
      if (!send(m)) return setFailed(true);
    }
    onDone();
  };

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={3}>Pick what goes to the room</Heading>
        <Text color="secondary">Change anything, and untick what you don't want. Your crew sees nothing until you add it.</Text>
      </VStack>
      <VStack gap={3}>
        <Text type="label" color="secondary">
          Tasks for the board
        </Text>
        {tasks.map((t, i) => (
          <HStack key={i} gap={3} vAlign="start">
            <CheckboxInput label={`Add task ${i + 1}`} isLabelHidden value={t.on} onChange={on => edit(setTasks, i, {on})} />
            <StackItem size="fill">
              <VStack gap={1}>
                <TextInput label={`Task ${i + 1}`} isLabelHidden value={t.title} isDisabled={!t.on} onChange={title => edit(setTasks, i, {title: title.slice(0, 200)})} />
                <TextInput label={`Details of task ${i + 1}`} isLabelHidden size="sm" placeholder="What done looks like" value={t.detail} isDisabled={!t.on} onChange={detail => edit(setTasks, i, {detail: detail.slice(0, 2000)})} />
              </VStack>
            </StackItem>
            <Selector
              width={140}
              label={`Who task ${i + 1} suits`}
              isLabelHidden
              value={t.role}
              isDisabled={!t.on}
              onChange={v => edit(setTasks, i, {role: v ?? ''})}
              options={[{value: '', label: 'Anyone'}, ...ROLES.map(r => ({value: r, label: r}))]}
            />
          </HStack>
        ))}
      </VStack>
      {notes.length > 0 && (
        <VStack gap={3}>
          <Divider />
          <Text type="label" color="secondary">
            Notes
          </Text>
          {notes.map((n, i) => (
            <HStack key={i} gap={3} vAlign="start">
              <CheckboxInput label={`Add note ${i + 1}`} isLabelHidden value={n.on} onChange={on => edit(setNotes, i, {on})} />
              <StackItem size="fill">
                <TextInput label={`Note ${i + 1}`} isLabelHidden value={n.text} isDisabled={!n.on} onChange={text => edit(setNotes, i, {text: text.slice(0, 2000)})} />
              </StackItem>
              <Selector width={140} label={`Kind of note ${i + 1}`} isLabelHidden value={n.kind} isDisabled={!n.on} onChange={v => edit(setNotes, i, {kind: (v as NoteKind) ?? 'decision'})} options={noteKinds} />
            </HStack>
          ))}
        </VStack>
      )}
      <VStack gap={3}>
        <Divider />
        <Text type="label" color="secondary">
          Roles
        </Text>
        {people.map(m => (
          <HStack key={m.id} gap={3} vAlign="center">
            <StackItem size="fill">
              <Text>{m.id === myId ? `${m.name} (you)` : m.name}</Text>
            </StackItem>
            <Selector
              label={`Role for ${m.name}`}
              isLabelHidden
              value={roles[m.id] ?? ''}
              onChange={v => setRoles(r => ({...r, [m.id]: v ?? ''}))}
              options={[{value: '', label: m.role ? `Stays ${m.role}` : 'No role for now'}, ...ROLES.map(r => ({value: r, label: r}))]}
            />
          </HStack>
        ))}
        <Text type="supporting" color="secondary">
          {state.host === myId ? 'People who join later pick their role on the Board tab.' : 'You can set your own role; the host sets other people’s.'}
        </Text>
      </VStack>
      {secret && <Text color="secondary">{`Something here looks like it contains ${secret}. The room is shared, so take it out first.`}</Text>}
      {failed && <Text color="secondary">The connection to the room dropped before everything was added. Check the Board and Notes, then try again with what is missing.</Text>}
      <HStack gap={2} wrap="wrap">
        <Button label={what ? `Add ${what}` : 'Nothing ticked'} variant="primary" isDisabled={!what || !!secret || !room.canSend} onClick={add} />
        {onBack && <Button label="Back" onClick={onBack} />}
        <Button label="Cancel" variant="ghost" onClick={onDone} />
      </HStack>
    </VStack>
  );
}

export function KickoffButton(room: Room) {
  const [shown] = usePref('kickoff');
  const [isOpen, setIsOpen] = useState(false);
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const secret = looksSecret(about);
  if (!shown) return null;
  const ask = async () => {
    setBusy(true);
    setError(null);
    const r = await window.crewsync.kickoff(about);
    setBusy(false);
    if (r.ok && r.plan) setPlan(r.plan);
    else setError(r.error ?? 'Your AI could not make a plan');
  };
  const close = () => {
    setIsOpen(false);
    setPlan(null);
    setError(null);
  };
  return (
    <>
      <Button label="Kick off a project" size="sm" isDisabled={!room.canSend} onClick={() => setIsOpen(true)} />
      <Dialog isOpen={isOpen} onOpenChange={o => !o && close()} width={760} padding={6} purpose="form">
        {plan ? (
          <PlanReview plan={plan} room={room} onDone={close} onBack={() => setPlan(null)} />
        ) : (
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={3}>Kick off a project</Heading>
              <Text color="secondary">Get first tasks, notes and roles to start from. You choose what goes to the room.</Text>
            </VStack>
            <TextArea
              label="What are you building?"
              value={about}
              onChange={v => setAbout(v.slice(0, 3000))}
              rows={4}
              placeholder="A few lines: what it does, who it is for, what you want to use."
              status={secret ? {type: 'error', message: `This looks like ${secret}. Leave it out.`} : undefined}
            />
            <HStack gap={3} vAlign="center">
              <Button label={busy ? 'Your AI is planning…' : 'Ask my AI for a plan'} variant="primary" isDisabled={busy || !about.trim() || !!secret} onClick={() => void ask()} />
              <Text type="supporting" color="secondary">
                Uses a little of your own Claude plan.
              </Text>
            </HStack>
            {error && <Text color="secondary">{error}</Text>}
            <Divider />
            <Text type="label" color="secondary">
              Or start from a template, without AI
            </Text>
            <List hasDividers>
              {TEMPLATES.map(t => (
                <ListItem key={t.id} label={t.name} description={t.about} endContent={<Button label={`Use ${t.name}`} size="sm" isDisabled={busy} onClick={() => setPlan(t)} />} />
              ))}
            </List>
            <HStack gap={2}>
              <Button label="Cancel" variant="ghost" onClick={close} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </>
  );
}

// ---- starting a room from a template ----

const pendingKey = (roomId: string) => `crewsync.template.${roomId}`;

export function TemplatePicker({value, onChange}: {value: string; onChange: (id: string) => void}) {
  const [shown] = usePref('kickoff');
  if (!shown) return null;
  return (
    <Selector
      label="Start with"
      value={value}
      onChange={v => onChange(v ?? '')}
      options={[{value: '', label: 'An empty room'}, ...TEMPLATES.map(t => ({value: t.id, label: t.name, description: t.about}))]}
    />
  );
}

/** The room was just made: remember which template to offer once the window is connected to it. */
export async function rememberTemplate(id: string) {
  const room = (await window.crewsync.config()).room;
  if (id && room) localStorage.setItem(pendingKey(room.roomId), id);
}

/** Opens the template picked while creating the room, once, for its creator to check and add. */
export function PendingTemplate(room: Room) {
  const roomId = room.state.roomId;
  const [id, setId] = useState<string | null>(null);
  useEffect(() => setId(localStorage.getItem(pendingKey(roomId))), [roomId]);
  const plan = TEMPLATES.find(t => t.id === id);
  const done = () => {
    localStorage.removeItem(pendingKey(roomId));
    setId(null);
  };
  return (
    <Dialog isOpen={!!plan} onOpenChange={o => !o && done()} width={760} padding={6} purpose="form">
      {plan && <PlanReview plan={plan} room={room} onDone={done} />}
    </Dialog>
  );
}
