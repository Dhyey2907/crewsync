// The room's board: tasks and bugs in three columns. Anyone (or any AI) adds; people take, give back and
// finish. Your role decides which free tasks are offered to you first.
import CopyButton from './CopyButton';
import {useEffect, useState} from 'react';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Avatar} from '@astryxdesign/core/Avatar';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Selector} from '@astryxdesign/core/Selector';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Switch} from '@astryxdesign/core/Switch';
import {useShown} from './jump';
import {ChatPicture, picturesOn} from './Pictures';
import {ROLES, isFromIssue, issueWords, modelLabel, type BoardTask, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {suggested, SuggestModel} from './StartTask';
import {useLaptopSettings} from './Look';
import Checklist, {stepsFrom} from './Checklist';
import {moveTask} from './boardMoves';

type Send = (m: ClientMessage) => boolean;
const roleOptions = [{value: '', label: 'Anyone'}, ...ROLES.map(r => ({value: r, label: r}))];

export default function BoardPanel(props: {state: RoomState; myId: string; canSend: boolean; send: Send; onStart?: (t: BoardTask) => void}) {
  const {state, myId, send} = props;
  const [show, setShow] = useState<'all' | 'task' | 'bug'>('all');
  const [adding, setAdding] = useState<'task' | 'bug' | null>(null);
  const [fixing, setFixing] = useState<BoardTask | null>(null);
  // Once the room says the task is yours, ask whether your AI should start on it.
  const [taking, setTaking] = useState<string | null>(null);
  const taken = taking ? props.state.board?.find(t => t.id === taking && t.status === 'doing') : undefined;
  useEffect(() => {
    if (!taken) return;
    setTaking(null);
    if (taken.owner === props.myId) props.onStart?.(taken);
  }, [taken?.id]);
  const [laptop] = useLaptopSettings();
  const repaired = new Set((state.board ?? []).map(t => t.fixes).filter(Boolean));
  const me = state.members.find(m => m.id === myId);
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const board = (state.board ?? []).filter(t => show === 'all' || t.kind === show);
  const iHost = state.host === myId;
  const doneIds = (state.board ?? []).filter(t => t.status === 'done').map(t => t.id);
  const {count: doneShown, marked} = useShown('task', doneIds, 15, show);
  useEffect(() => {
    if (marked) setShow('all');
  }, [marked]);
  // Dragging a card does what the buttons on it do.
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<BoardTask['status'] | null>(null);
  const canDrag = !!laptop?.dragTasks && props.canSend;
  const moving = dragged ? (state.board ?? []).find(t => t.id === dragged) : undefined;
  const movesTo = (to: BoardTask['status']) => (moving ? moveTask(moving, to, myId, iHost) : null);
  const columns: Array<{status: BoardTask['status']; title: string}> = [
    {status: 'todo', title: 'To do'},
    {status: 'doing', title: 'Doing'},
    {status: 'done', title: 'Done'},
  ];

  return (
    <VStack gap={4} padding={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Heading level={3} accessibilityLevel={2}>
          Board
        </Heading>
        <SegmentedControl label="Show" value={show} onChange={v => setShow(v as typeof show)} size="sm">
          <SegmentedControlItem value="all" label="Everything" />
          <SegmentedControlItem value="task" label="Tasks" />
          <SegmentedControlItem value="bug" label="Bugs" />
        </SegmentedControl>
        <StackItem size="fill" />
        <Selector
          label="My role"
          value={me?.role ?? ''}
          isDisabled={!props.canSend}
          onChange={v => send({type: 'set_role', role: v || null})}
          options={[{value: '', label: 'No role'}, ...ROLES.map(r => ({value: r, label: r}))]}
        />
        <Button label="Report a bug" size="sm" isDisabled={!props.canSend} onClick={() => setAdding('bug')} />
        <Button label="Add a task" size="sm" variant="primary" isDisabled={!props.canSend} onClick={() => setAdding('task')} />
      </HStack>
      {!state.board?.length && (
        <EmptyState
          title="The board is empty"
          description="Put work here so everyone, and every AI, can see what is waiting, who is on it and what is done."
          actions={<Button label="Add the first task" variant="primary" isDisabled={!props.canSend} onClick={() => setAdding('task')} />}
        />
      )}
      <Grid columns={{minWidth: 260, max: 3, repeat: 'fit'}} gap={3} style={state.board?.length ? undefined : {display: 'none'}}>
        {columns.map(col => {
          const items = board.filter(t => t.status === col.status).slice(col.status === 'done' ? -doneShown : 0).reverse();
          return (
            <VStack
              key={col.status}
              gap={2}
              data-column={col.status}
              style={{borderRadius: 'var(--radius-container)', ...(moving && movesTo(col.status) ? {outline: `2px ${over === col.status ? 'solid var(--color-border-emphasized)' : 'dashed var(--color-border)'}`, outlineOffset: 4} : {})}}
              onDragOver={e => {
                if (!movesTo(col.status)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setOver(col.status);
              }}
              onDragLeave={e => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
              onDrop={e => {
                const moves = movesTo(col.status);
                if (!moves) return;
                e.preventDefault();
                for (const m of moves) send(m);
                setDragged(null);
                setOver(null);
              }}>
              <Text type="label" color="secondary">
                {`${col.title} · ${items.length}`}
              </Text>
              {items.length === 0 && (
                <Text type="supporting" color="secondary">
                  {col.status === 'todo' ? 'Nothing waiting. Add a task, or let Split work fill the board.' : col.status === 'done' ? 'Finished tasks come here.' : 'Nobody is working on a task now.'}
                </Text>
              )}
              {items.map(t => (
                <Card
                  key={t.id}
                  id={`task-${t.id}`}
                  draggable={canDrag && columns.some(c => moveTask(t, c.status, myId, iHost))}
                  onDragStart={e => {
                    e.dataTransfer.setData('text/plain', t.title);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragged(t.id);
                  }}
                  onDragEnd={() => (setDragged(null), setOver(null))}
                  padding={3} variant={marked === t.id ? 'blue' : t.kind === 'bug' ? 'red' : 'default'}>
                  <VStack gap={2}>
                    <Text weight="semibold">{t.title}</Text>
                    {t.detail && (
                      <Text type="supporting" color="secondary" {...(isFromIssue(t) ? {maxLines: 4} : {})}>
                        {isFromIssue(t) ? issueWords(t.detail) : t.detail}
                      </Text>
                    )}
                    <Text type="supporting" color="secondary">
                      {[t.small ? 'Small fix' : t.kind === 'bug' ? 'Bug' : 'Task', t.role ?? null, isFromIssue(t) ? 'from GitHub' : null, t.pipe ? 'Pipeline step' : null, t.fixes ? 'fixes a finished task' : null, repaired.has(t.id) ? 'needed a fix' : null, `added by ${t.by === myId ? 'you' : name(t.by)}`, t.model ? `${modelLabel(t.model)} suggested` : null].filter(Boolean).join(' · ')}
                    </Text>
                    {t.owner && (
                      <HStack gap={1.5} vAlign="center">
                        <Avatar name={name(t.owner)} size="xsm" tooltip={false} />
                        <Text type="supporting">{t.status === 'done' ? `Done by ${name(t.owner)}` : `${name(t.owner)} ${t.owner === myId ? 'are' : 'is'} on it`}</Text>
                      </HStack>
                    )}
                    {laptop?.checklists && !isFromIssue(t) && <Checklist task={t} canSend={props.canSend} canRemove={t.by === myId || t.owner === myId || iHost} send={send} nameOf={name} />}
                    {t.status === 'done' && t.proof && (
                      <VStack gap={1}>
                        <Text type="supporting" weight="semibold">Proof</Text>
                        {t.proof.text && <Text type="supporting" style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{t.proof.text}</Text>}
                        {t.proof.picture && t.owner && picturesOn() && <ChatPicture id={t.proof.picture} caption="" message={{by: t.owner}} state={state} myId={myId} />}
                      </VStack>
                    )}
                    <HStack gap={1.5} wrap="wrap">
                      {t.status === 'doing' && t.owner === myId && props.onStart && <Button label="Start my AI on it" size="sm" onClick={() => props.onStart!(t)} />}
                      {t.status === 'todo' && <Button label="Take it" size="sm" isDisabled={!props.canSend} onClick={() => send({type: 'board_take', id: t.id}) && setTaking(t.id)} />}
                      {t.status === 'doing' && (t.owner === myId || iHost) && (
                        <>
                          <Button label="Done" size="sm" variant="primary" isDisabled={!props.canSend} onClick={() => send({type: 'board_done', id: t.id})} />
                          <Button label="Give back" size="sm" variant="ghost" isDisabled={!props.canSend} onClick={() => send({type: 'board_drop', id: t.id})} />
                        </>
                      )}
                      {t.status === 'done' && laptop?.scorecard && <Button label="It needed a fix" size="sm" variant="ghost" isDisabled={!props.canSend} onClick={() => (setFixing(t), setAdding('bug'))} />}
                      <CopyButton text={[t.title, t.detail].filter(Boolean).join('\n\n')} />
                      {(t.by === myId || iHost) && t.status !== 'doing' && (
                        <Button label="Remove" size="sm" variant="ghost" isDisabled={!props.canSend} onClick={() => send({type: 'board_remove', id: t.id})} />
                      )}
                    </HStack>
                  </VStack>
                </Card>
              ))}
            </VStack>
          );
        })}
      </Grid>
      <AddDialog key={fixing?.id ?? 'new'} kind={adding} fixes={fixing} onClose={() => (setAdding(null), setFixing(null))} send={send} />
    </VStack>
  );
}

/** The quick line for tiny fixes: type it, press Enter, and an AI that is free takes it. */
export function SmallFixes({state, canSend, send, takes, onTakes}: {state: RoomState; canSend: boolean; send: Send; takes: boolean; onTakes: (on: boolean) => void}) {
  const [text, setText] = useState('');
  const secret = looksSecret(text);
  const waiting = (state.board ?? []).filter(t => t.small && t.status === 'todo').length;
  const add = () => {
    if (!text.trim() || secret || !canSend) return;
    if (send({type: 'board_add', title: text.trim().slice(0, 200), kind: 'task', small: true})) setText('');
  };
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <TextInput label="Small fix" description={secret ? `That looks like ${secret}. Leave it out.` : undefined} placeholder="Fix the typo in the footer" value={text} onChange={setText} onEnter={add} />
        </StackItem>
        <Button label="Send small fix" size="sm" isDisabled={!canSend || !text.trim() || !!secret} onClick={add} />
      </HStack>
      <Switch
        label="My AI takes small fixes"
        description={`When it is free, one after the other. At most 5 an hour, within your daily limit.${waiting ? ` ${waiting} waiting now.` : ''}`}
        value={takes}
        onChange={onTakes}
      />
    </VStack>
  );
}

function AddDialog(props: {kind: 'task' | 'bug' | null; fixes: BoardTask | null; onClose: () => void; send: Send}) {
  const [title, setTitle] = useState(props.fixes ? `Fix: ${props.fixes.title}`.slice(0, 200) : '');
  const [detail, setDetail] = useState('');
  const [steps, setSteps] = useState('');
  const [laptop] = useLaptopSettings();
  const [role, setRole] = useState('');
  const [model, setModel] = useState('');
  const secret = looksSecret(`${title}\n${detail}\n${steps}`);
  const bug = props.kind === 'bug';
  return (
    <Dialog isOpen={!!props.kind} onOpenChange={o => !o && props.onClose()} width={520} padding={6} purpose="form">
      <VStack gap={3}>
        <Heading level={3}>{props.fixes ? 'What needed fixing?' : bug ? 'Report a bug' : 'Add a task'}</Heading>
        {props.fixes && <Text color="secondary">{`Goes on the board as a bug that belongs to "${props.fixes.title}", and counts in the AI scorecard.`}</Text>}
        <TextInput label={bug ? "What's wrong" : 'Task'} value={title} onChange={setTitle} />
        <TextArea label={bug ? 'How to see it' : 'Details (optional)'} value={detail} onChange={setDetail} rows={3} />
        {laptop?.checklists && !bug && <TextArea label="Steps (optional)" description="One per line. Each can be ticked off on the board." value={steps} onChange={setSteps} rows={3} />}
        <Selector label="Who it suits" value={role} onChange={v => setRole(v ?? '')} options={roleOptions} />
        <SuggestModel value={model} onChange={setModel} />
        {secret && <Text color="secondary">{`This looks like it contains ${secret}. The board is shared, so leave it out.`}</Text>}
        <HStack gap={2}>
          <Button
            label={bug ? 'Report it' : 'Add it'}
            variant="primary"
            isDisabled={!title.trim() || !!secret}
            onClick={() => {
              props.send({type: 'board_add', title, kind: bug ? 'bug' : 'task', ...(detail.trim() ? {detail} : {}), ...(role ? {role} : {}), ...suggested(model), ...(stepsFrom(steps).length ? {checks: stepsFrom(steps)} : {}), ...(props.fixes ? {fixes: props.fixes.id} : {})});
              setTitle('');
              setDetail('');
              setSteps('');
              setRole('');
              setModel('');
              props.onClose();
            }}
          />
          <Button label="Cancel" variant="ghost" onClick={props.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
