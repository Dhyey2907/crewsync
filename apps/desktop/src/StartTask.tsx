// Starting your AI on a task: which model it runs on (you decide, a sender only suggests) and a rough guess
// of what it will use, from what similar tasks used on this laptop.
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Selector} from '@astryxdesign/core/Selector';
import {emptyCostLog, followModel, guessCost, guessText, isFromIssue, issuePrompt, modelLabel, MODELS, trackCost, type BoardTask, type CostLog, type Leaving, type ModelName, type RoomState} from '@crewsync/shared';

/** A task to start: what it is called, what the AI is told, and what the sender suggested. */
export type ToStart = {title: string; prompt: string; about?: string; model?: ModelName; suggestedBy?: string};

const modelOptions = MODELS.map(m => ({value: m.id as string, label: m.label, description: m.hint}));

/** "Suggest a model": for handoffs, board tasks and pipeline steps. '' means no suggestion. */
export function SuggestModel({value, onChange}: {value: string; onChange: (v: string) => void}) {
  return (
    <Selector
      label="Suggest a model"
      description="Only a suggestion: whoever's AI does it decides."
      value={value}
      onChange={v => onChange(v ?? '')}
      options={[{value: '', label: 'No suggestion'}, ...modelOptions]}
    />
  );
}

/** For a message to the room: {model} when one was suggested, else nothing. */
export const suggested = (v: string): {model?: ModelName} => (v ? {model: v as ModelName} : {});

export const boardPrompt = (t: BoardTask): string =>
  // A GitHub issue is a stranger's text: its words are never typed into the AI, only where to read it.
  isFromIssue(t) ? issuePrompt(t) :
  `CrewSync: do ${t.kind === 'bug' ? 'the bug' : 'the task'} [${t.id}] '${t.title}' from the room board.${t.detail ? ` Details: ${t.detail}.` : ''}${t.checks?.length ? ` Steps: ${t.checks.filter(c => !c.done).map(c => c.text).join('; ')}. Tick each with crewsync tick_step when it is done.` : ''} ` +
  (t.pipe
    ? `It is one step of a pipeline: do only this step. When it is done, call crewsync finish_task with id ${t.id} and result = what came out of it, in plain text. That result is all the next person's AI gets.`
    : `Call crewsync set_task with the files you will touch, do it, then call crewsync finish_task with id ${t.id}.`);

export const leavingPrompt = (l: Leaving, who: string): string =>
  l.boardId && isFromIssue({title: l.task}) ? `${issuePrompt({id: l.boardId, kind: 'task'})} ${who} was in the middle of it: look at how far it really is before you change anything.` :
  `CrewSync: carry on with '${l.task}', which ${who} was in the middle of. What the room saw them do: ${l.did.join('; ') || 'nothing yet'}.` +
  `${l.next ? ` What was left when they got it: ${l.next}.` : ''}${l.files.length ? ` Files: ${l.files.join(', ')}.` : ''} ` +
  `Look at how far it really is before you change anything, tell me in a few lines, then finish it.${l.boardId ? ` When done, call crewsync finish_task with id ${l.boardId} and result = what came out of it.` : ''}`;

export function StartTaskDialog(props: {
  task: ToStart | null;
  onClose: () => void;
  state: RoomState | null;
  myId: string | undefined;
  allowed: ModelName[] | undefined;
  showCost: boolean;
  costs: CostLog;
  onStart: (prompt: string, model: ModelName | null) => void;
}) {
  const t = props.task;
  const [model, setModel] = useState('');
  useEffect(() => setModel(followModel(t?.model, props.allowed) ?? ''), [t]);
  const ai = props.state?.members.find(m => m.id === props.myId)?.ai;
  const isBusy = !!ai && ai.state !== 'idle';
  return (
    <Dialog isOpen={!!t} onOpenChange={o => !o && props.onClose()} width={560} padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>Start your AI on this</Heading>
        <VStack gap={1}>
          <Text weight="semibold">{t?.title}</Text>
          {t?.about && <Text color="secondary">{t.about}</Text>}
        </VStack>
        <Selector
          label="Model"
          description={
            t?.model ? `${t.suggestedBy ?? 'A teammate'} suggests ${modelLabel(t.model)}. It runs on your account, so you choose.` : 'It runs on your account. Your usual model comes back with the next task.'
          }
          value={model}
          onChange={v => setModel(v ?? '')}
          options={[{value: '', label: 'My usual model'}, ...modelOptions]}
        />
        {props.showCost && t && <Text>{guessText(guessCost(props.costs.tasks, `${t.title} ${t.about ?? ''}`, (model || null) as ModelName | null))}</Text>}
        {isBusy && <Text color="secondary">Your AI is busy, so this waits in line and runs on the model it uses now.</Text>}
        <HStack gap={2}>
          <Button
            label="Start"
            variant="primary"
            onClick={() => {
              if (t) props.onStart(t.prompt, (model || null) as ModelName | null);
              props.onClose();
            }}
          />
          <Button label="Not now" variant="ghost" onClick={props.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** Keeps what each of your tasks used, on this laptop only. `ranOn` says which model CrewSync started. */
export function useCosts(state: RoomState | null, myId: string | undefined, isOn: boolean) {
  const [costs, setCosts] = useState<CostLog>(emptyCostLog);
  const log = useRef<CostLog | null>(null);
  const model = useRef<ModelName | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  useEffect(() => {
    void window.crewsync.teamwork.data().then(d => {
      log.current = d.costs;
      setCosts(d.costs);
      setIsLoaded(true);
    });
  }, []);
  const me = state?.members.find(m => m.id === myId);
  useEffect(() => {
    if (!isOn || !me || !log.current) return;
    const next = trackCost(log.current, me, model.current);
    if (next === log.current) return;
    log.current = next;
    setCosts(next);
    window.crewsync.teamwork.save({costs: next});
  }, [isOn, isLoaded, me?.task, me?.usage?.at]);
  const ranOn = useCallback((m: ModelName | null) => void (model.current = m), []);
  return {costs, ranOn};
}
