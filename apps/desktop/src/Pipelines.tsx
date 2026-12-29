// AI pipelines: steps across people, each starting when the one before it is finished.
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {modelLabel, PIPELINE_STEPS, type ClientMessage, type Pipeline, type PipelineStep, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {boardPrompt, suggested, SuggestModel, type ToStart} from './StartTask';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean; onStart: (t: ToStart) => void};
const time = (t: number) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

export default function PipelinesPanel(props: Props) {
  const {state} = props;
  const [isAdding, setIsAdding] = useState(false);
  const all = [...(state.teamwork?.pipelines ?? [])].reverse();
  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center">
        <StackItem size="fill">
          <Text color="secondary">
            Each step starts when the one before it is finished, and gets its result. It starts by itself for people who let teammates' AIs give their AI
            work. For everyone else it waits until they take it.
          </Text>
        </StackItem>
        <Button style={{flexShrink: 0}} label="New pipeline" size="sm" variant="primary" isDisabled={!props.canSend} onClick={() => setIsAdding(true)} />
      </HStack>
      {!all.length && <Text color="secondary">No pipelines yet. For example: one person's AI plans, the next one builds, the last one tests.</Text>}
      {all.map(p => (
        <PipelineCard key={p.id} p={p} {...props} />
      ))}
      <NewPipeline isOpen={isAdding} onClose={() => setIsAdding(false)} {...props} />
    </VStack>
  );
}

const tone = {waiting: 'neutral', asked: 'accent', doing: 'success', done: 'neutral', stuck: 'warning'} as const;

function PipelineCard({p, state, myId, canSend, send, onStart}: Props & {p: Pipeline}) {
  const [finishing, setFinishing] = useState<string | null>(null);
  const [result, setResult] = useState('');
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? 'Someone'));
  const mayRun = p.by === myId || state.host === myId;
  const done = p.steps.filter(s => s.status === 'done').length;
  const says = (s: PipelineStep) => {
    if (s.status === 'done') return `Done${s.doneAt ? ` at ${time(s.doneAt)}` : ''}`;
    if (p.status === 'stopped') return s.status === 'doing' ? 'Was being worked on when the pipeline was stopped' : 'Not started';
    if (s.status === 'waiting') return 'Waits for the step before it';
    if (s.status === 'asked') return s.to === myId ? 'Waiting for you to take it' : `Waiting for ${name(s.to)} to take it`;
    if (s.status === 'doing') return s.to === myId ? 'You are on it' : `${name(s.to)} is on it`;
    return `Stuck: ${s.note ?? 'nobody has it'}`;
  };
  const secret = looksSecret(result);
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="center">
          <VStack gap={0.5}>
            <Text weight="semibold">{p.title}</Text>
            <Text type="supporting" color="secondary">
              {`${p.status === 'done' ? 'Finished' : p.status === 'stopped' ? 'Stopped' : `Step ${Math.min(done + 1, p.steps.length)} of ${p.steps.length}`} · started by ${p.by === myId ? 'you' : name(p.by)} at ${time(p.at)}`}
            </Text>
          </VStack>
          <StackItem size="fill" />
          {p.status === 'running' && mayRun && (
            <Button style={{flexShrink: 0}} label="Stop pipeline" size="sm" isDisabled={!canSend} onClick={() => send({type: 'pipeline_stop', id: p.id})} />
          )}
        </HStack>
        <List hasDividers>
          {p.steps.map((s, i) => {
            const task = state.board?.find(t => t.id === s.handoff);
            const handoff = state.handoffs.find(h => h.id === s.handoff && h.status === 'open');
            return (
              <ListItem
                key={i}
                startContent={<StatusDot variant={p.status === 'stopped' && s.status !== 'done' ? 'neutral' : tone[s.status]} label={says(s)} />}
                label={<Text weight="semibold">{`${i + 1}. ${name(s.to)}: ${s.task}`}</Text>}
                description={
                  <VStack gap={2}>
                    <Text type="supporting" color="secondary">
                      {says(s) + (s.model ? ` · ${modelLabel(s.model)} suggested` : '')}
                    </Text>
                    {s.result && <Text>{s.result}</Text>}
                    {p.status === 'running' && s.to === myId && s.status === 'asked' && handoff && (
                      <HStack gap={2}>
                        <Button label="Take it over" size="sm" variant="primary" isDisabled={!canSend} onClick={() => send({type: 'handoff_answer', id: handoff.id, accept: true})} />
                        <Button label="Turn down" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'handoff_answer', id: handoff.id, accept: false})} />
                      </HStack>
                    )}
                    {p.status === 'running' && s.to === myId && s.status === 'doing' && task && (
                      <HStack gap={2}>
                        <Button
                          label="Start my AI on it"
                          size="sm"
                          onClick={() => {
                            const before = p.steps[i - 1]?.result;
                            onStart({
                              title: s.task,
                              about: `Step ${i + 1} of "${p.title}"`,
                              prompt: `${boardPrompt(task)}${before ? ` The step before gave: ${before}` : ''}`,
                              model: s.model,
                              suggestedBy: name(p.by),
                            });
                          }}
                        />
                        <Button label="Finish this step" size="sm" onClick={() => (setResult(''), setFinishing(task.id))} />
                      </HStack>
                    )}
                    {p.status === 'running' && s.status === 'stuck' && mayRun && (
                      <HStack gap={2} vAlign="end">
                        <Button label="Hand it over again" size="sm" isDisabled={!canSend} onClick={() => send({type: 'pipeline_retry', id: p.id})} />
                        <Selector
                          label="Or give it to"
                          size="sm"
                          placeholder="Someone else"
                          value={null}
                          hasClear
                          onChange={v => v && send({type: 'pipeline_retry', id: p.id, to: v})}
                          options={state.members.filter(m => !m.hasLeft && m.id !== s.to).map(m => ({value: m.id, label: m.id === myId ? `${m.name} (you)` : m.name}))}
                        />
                      </HStack>
                    )}
                  </VStack>
                }
              />
            );
          })}
        </List>
      </VStack>
      <Dialog isOpen={!!finishing} onOpenChange={o => !o && setFinishing(null)} width={520} padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Finish this step</Heading>
          <TextArea label="What came out of it" description="This text is what the next person's AI gets." value={result} onChange={setResult} rows={5} />
          {secret && <Text color="secondary">{`This looks like it contains ${secret}. The room sees it, so leave it out.`}</Text>}
          <HStack gap={2}>
            <Button
              label="Finish"
              variant="primary"
              isDisabled={!result.trim() || result.length > 2000 || !!secret}
              onClick={() => {
                if (finishing && send({type: 'board_done', id: finishing, result: result.trim()})) setFinishing(null);
              }}
            />
            <Button label="Cancel" variant="ghost" onClick={() => setFinishing(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </Card>
  );
}

type Draft = {to: string; task: string; model: string};

function NewPipeline({isOpen, onClose, state, myId, send}: Props & {isOpen: boolean; onClose: () => void}) {
  const people = state.members.filter(m => !m.hasLeft);
  const fresh = (): Draft[] => [0, 1].map(i => ({to: people[i % Math.max(1, people.length)]?.id ?? myId, task: '', model: ''}));
  const [title, setTitle] = useState('');
  const [steps, setSteps] = useState<Draft[]>(fresh);
  const set = (i: number, c: Partial<Draft>) => setSteps(steps.map((s, j) => (j === i ? {...s, ...c} : s)));
  const secret = looksSecret([title, ...steps.map(s => s.task)].join('\n'));
  const isReady = !!title.trim() && title.length <= 120 && steps.every(s => s.task.trim().length >= 3 && s.task.length <= 1000 && people.some(m => m.id === s.to)) && !secret;
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={640} padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>New pipeline</Heading>
        <Text color="secondary">Steps pass on text, not files. If the next person needs the files too, turn on file sharing.</Text>
        <TextInput label="What it is for" value={title} onChange={setTitle} />
        {steps.map((s, i) => (
          <Card key={i} padding={3}>
            <VStack gap={3}>
              <HStack gap={3} vAlign="end">
                <StackItem size="fill">
                  <Selector
                    label={`Step ${i + 1}: who`}
                    value={s.to}
                    onChange={v => v && set(i, {to: v})}
                    options={people.map(m => ({value: m.id, label: m.id === myId ? `${m.name} (you)` : m.name}))}
                  />
                </StackItem>
                {steps.length > 2 && <Button label="Remove step" size="sm" variant="ghost" onClick={() => setSteps(steps.filter((_, j) => j !== i))} />}
              </HStack>
              <TextArea label={`Step ${i + 1}: what their AI should do`} value={s.task} onChange={v => set(i, {task: v})} rows={2} />
              <SuggestModel value={s.model} onChange={v => set(i, {model: v})} />
            </VStack>
          </Card>
        ))}
        {secret && <Text color="secondary">{`This looks like it contains ${secret}. Pipelines are shared, so leave it out.`}</Text>}
        <HStack gap={2}>
          <Button
            label="Start pipeline"
            variant="primary"
            isDisabled={!isReady}
            onClick={() => {
              if (!send({type: 'pipeline_start', title: title.trim(), steps: steps.map(s => ({to: s.to, task: s.task.trim(), ...suggested(s.model)}))})) return;
              setTitle('');
              setSteps(fresh());
              onClose();
            }}
          />
          {steps.length < PIPELINE_STEPS && (
            <Button label="Add a step" onClick={() => setSteps([...steps, {to: people[steps.length % people.length]?.id ?? myId, task: '', model: ''}])} />
          )}
          <Button label="Cancel" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
