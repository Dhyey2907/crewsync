// Handoffs in the window: hand your task to someone, and take over what was handed to you.
import CopyButton from './CopyButton';
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {modelLabel, type ClientMessage, type Handoff, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {suggested, SuggestModel} from './StartTask';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};

/** Banners for tasks handed to you, plus a line for the ones you handed and are waiting on. */
export function HandoffInbox({state, myId, canSend, send, onStart}: Props & {onStart?: (h: Handoff) => void}) {
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? id;
  const mine = (state.handoffs ?? []).filter(h => h.to === myId && h.status === 'open');
  const sent = (state.handoffs ?? []).filter(h => h.from === myId && h.to !== myId && h.status === 'open');
  if (!mine.length && !sent.length) return null;
  return (
    <VStack gap={3} padding={4}>
      {mine.map(h => (
        <Banner
          key={h.id}
          status="info"
          title={`${name(h.from)} handed you "${h.task}"`}
          collapsible={false}
          endContent={
            <HStack gap={2}>
              <Button label="Take it over" size="sm" variant="primary" isDisabled={!canSend} onClick={() => send({type: 'handoff_answer', id: h.id, accept: true})} />
              {onStart && (
                <Button label="Take over and start my AI" size="sm" isDisabled={!canSend} onClick={() => send({type: 'handoff_answer', id: h.id, accept: true}) && onStart(h)} />
              )}
              <CopyButton text={[h.task, `Done so far: ${h.done}`, `Next: ${h.next}`, h.files.length ? `Files: ${h.files.join(', ')}` : ''].filter(Boolean).join('\n')} />
              <Button label="Turn down" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'handoff_answer', id: h.id, accept: false})} />
            </HStack>
          }>
          <VStack gap={1}>
            <Text>
              <Text weight="semibold">Done: </Text>
              {h.done}
            </Text>
            <Text>
              <Text weight="semibold">Next: </Text>
              {h.next}
            </Text>
            {h.files.length > 0 && (
              <Text type="code" color="secondary">
                {h.files.join(', ')}
              </Text>
            )}
            {h.model && <Text color="secondary">{`${name(h.from)} suggests ${modelLabel(h.model)}. You decide what runs on your account.`}</Text>}
          </VStack>
        </Banner>
      ))}
      {sent.map(h => (
        <Text key={h.id} color="secondary">
          You handed "{h.task}" to {name(h.to)}. Waiting for them to take it over.
        </Text>
      ))}
    </VStack>
  );
}

/** "Hand off my task": who to, what is done, what is next. */
export function HandoffButton({state, myId, canSend, send}: Props) {
  const me = state.members.find(m => m.id === myId);
  const others = state.members.filter(m => m.id !== myId && !m.hasLeft);
  const [isOpen, setIsOpen] = useState(false);
  const [to, setTo] = useState<string>('');
  const [task, setTask] = useState('');
  const [done, setDone] = useState('');
  const [next, setNext] = useState('');
  const [model, setModel] = useState('');
  const secret = looksSecret(`${task}\n${done}\n${next}`);

  const open = () => {
    setTo(others.find(m => m.online)?.id ?? others[0]?.id ?? '');
    setTask(me?.task ?? '');
    setDone('');
    setNext('');
    setModel('');
    setIsOpen(true);
  };
  return (
    <>
      <Button label="Hand off my task" size="sm" isDisabled={!canSend || others.length === 0} onClick={open} />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={560} padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Hand off a task</Heading>
          <Text color="secondary">
            Their AI gets the task, what's done, what's next and the files, and your claims on those files move to them when they take it over.
          </Text>
          <Selector
            label="Hand to"
            value={to}
            onChange={v => v && setTo(v)}
            options={others.map(m => ({value: m.id, label: m.name, description: `${m.agent} · ${m.online ? 'online' : 'offline'}`}))}
          />
          <TextInput label="Task" value={task} onChange={setTask} />
          <TextArea label="What's done" value={done} onChange={setDone} rows={3} />
          <TextArea label="What's next" value={next} onChange={setNext} rows={3} />
          <SuggestModel value={model} onChange={setModel} />
          {me?.files.length ? <Text type="code" color="secondary">Files: {me.files.join(', ')}</Text> : null}
          {secret && <Text color="secondary">This looks like it contains {secret}. Handoffs are shared, so leave it out.</Text>}
          <HStack gap={2}>
            <Button
              label="Hand off"
              variant="primary"
              isDisabled={!to || task.trim().length < 3 || !done.trim() || !next.trim() || !!secret}
              onClick={() => {
                if (send({type: 'handoff', to, task: task.trim(), done: done.trim(), next: next.trim(), files: me?.files ?? [], ...suggested(model)})) setIsOpen(false);
              }}
            />
            <Button label="Cancel" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
