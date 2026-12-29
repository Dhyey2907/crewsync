// "Split work": describe a big job, your AI cuts it into parts and says who could take each one. You can change
// everything before it goes out. Friends get their first part as a handoff; the rest waits on the board.
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {scorecard, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {useLaptopSettings} from './Look';
import {matchPerson, partMessages, type Part} from './split-parts';

export function SplitWorkButton({state, myId, canSend, send}: {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [laptop] = useLaptopSettings();
  const [isOpen, setIsOpen] = useState(false);
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parts, setParts] = useState<Part[] | null>(null);
  const people = state.members.filter(m => !m.hasLeft);
  const name = (id: string) => people.find(m => m.id === id)?.name ?? 'someone';
  if (laptop && !laptop.splitWork) return null;

  const split = async () => {
    setBusy(true);
    setError(null);
    setParts(null);
    const known = laptop?.scorecard === false ? [] : scorecard(state.board ?? [], state.members).slice(0, 20);
    const r = await window.crewsync.splitWork(goal, known.map(s => `${name(s.who)}'s AI: ${s.done} ${s.kind}${s.fixes ? `, ${s.fixes} needed a fix later` : ''}`).join('\n'));
    setBusy(false);
    if (r.ok && r.tasks) setParts(r.tasks.map(t => ({isOn: true, to: matchPerson(people, t.person), task: t.task, detail: t.detail, role: t.role, why: t.why})));
    else setError(r.error ?? 'Could not split the work');
  };
  const chosen = (parts ?? []).filter(p => p.isOn && p.task.trim().length > 2);
  const secret = looksSecret([goal, ...chosen.flatMap(p => [p.task, p.detail])].join('\n'));
  const change = (i: number, c: Partial<Part>) => setParts(list => list!.map((p, k) => (k === i ? {...p, ...c} : p)));

  const sendAll = () => {
    const iAmBusy = !!people.find(m => m.id === myId)?.task;
    const all = partMessages(chosen, myId, iAmBusy, goal.trim(), name);
    if (!all.every(m => send(m))) return setError('The room could not be reached. Try again.');
    send({type: 'chat', text: `Split "${goal.trim()}": ${chosen.map(p => `${p.to ? name(p.to) : 'the board'}: ${p.task.trim()}`).join('; ')}`.slice(0, 1900)});
    setIsOpen(false);
    setGoal('');
    setParts(null);
  };

  return (
    <>
      <Button label="Split work" size="sm" isDisabled={!canSend} onClick={() => setIsOpen(true)} />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={680} maxHeight="90dvh" padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Split a big job</Heading>
          {!parts && <Text color="secondary">
            Say what you want built. Your AI looks at who is in the room and what they are on, cuts the job into parts and suggests who takes each. You decide what goes out. Nobody's AI starts
            before that person says yes.
          </Text>}
          <TextArea label="What to build" rows={parts ? 1 : 3} value={goal} onChange={v => (setGoal(v), setParts(null))} />
          {error && <Text color="secondary">{error}</Text>}
          {busy && <Text color="secondary">Your AI is cutting it into parts. This takes a minute or so…</Text>}
          {parts && (
            <VStack gap={3} style={{maxHeight: '38vh', overflow: 'auto'}}>
              {parts.map((p, i) => (
                <VStack key={i} gap={2}>
                  {i > 0 && <Divider />}
                  <HStack gap={2} vAlign="end">
                    <CheckboxInput label={`Use part ${i + 1}`} isLabelHidden value={p.isOn} onChange={v => change(i, {isOn: v})} />
                    <StackItem size="fill">
                      <TextInput label={`Part ${i + 1}`} value={p.task} onChange={v => change(i, {task: v})} isDisabled={!p.isOn} />
                    </StackItem>
                    <Selector
                      label="Who"
                      value={p.to}
                      onChange={v => change(i, {to: v ?? ''})}
                      isDisabled={!p.isOn}
                      options={[{value: '', label: 'Anyone (board)'}, ...people.map(m => ({value: m.id, label: m.id === myId ? `${m.name} (you)` : m.name}))]}
                    />
                  </HStack>
                  <Text type="supporting" color="secondary">
                    {[p.detail, p.why && `Why: ${p.why}`].filter(Boolean).join(' ')}
                  </Text>
                </VStack>
              ))}
            </VStack>
          )}
          {parts && (
            <Text type="supporting" color="secondary">
              Each friend gets their first part to take over or turn down. More parts for the same person, and parts for anyone, go on the board.
            </Text>
          )}
          {secret && <Text color="secondary">{`This looks like it contains ${secret}. Everyone would see it, so leave it out.`}</Text>}
          <HStack gap={2}>
            {parts ? (
              <>
                <Button label="Send to everyone" variant="primary" isDisabled={!chosen.length || !canSend || !!secret} onClick={sendAll} />
                <Button label="Try again" onClick={() => void split()} />
              </>
            ) : (
              <Button label="Split it" variant="primary" isDisabled={!goal.trim() || busy || !!secret} onClick={() => void split()} />
            )}
            <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
