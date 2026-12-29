// Plans a teammate checks before an AI changes anything, handing work on when the plan limit is close, and
// "tell me when": waiting for a task, a file or a person. Notices at the top, and the Plans and Waiting pages.
import {popUp} from './notify';
import {useCallback, useEffect, useRef, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {List, ListItem} from '@astryxdesign/core/List';
import {Markdown} from '@astryxdesign/core/Markdown';
import {Selector} from '@astryxdesign/core/Selector';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {normalizePath, planOf, type AiPlan, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import type {Limits, Watch} from '../electron/left-notes';
import {useLaptopSettings} from './Look';
import {isOver, WATCH_FRESH} from './waits';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};
const nameIn = (state: RoomState, id: string | undefined) => state.members.find(m => m.id === id)?.name ?? 'a teammate';
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function PlanDialog({plan, state, myId, canSend, send, onClose}: Props & {plan: AiPlan | null; onClose: () => void}) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [plan?.id]);
  const waits = plan?.state === 'waiting';
  const mine = plan?.by === myId;
  const answer = (ok: boolean) => plan && send({type: 'plan_answer', id: plan.id, ok, ...(note.trim() ? {note: note.trim()} : {})}) && onClose();
  return (
    <Dialog isOpen={!!plan} onOpenChange={o => !o && onClose()} width={600} padding={6} purpose="form">
      {plan && (
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={3}>{plan.title}</Heading>
            <Text type="supporting" color="secondary">{mine ? "Your AI's plan" : `${nameIn(state, plan.by)}'s AI wants to do this`}</Text>
          </VStack>
          <VStack style={{maxHeight: '45vh', overflowY: 'auto'}}>
            <Markdown>{plan.text}</Markdown>
          </VStack>
          {!waits && <Text color="secondary">{answered(plan, state, myId)}</Text>}
          {waits && !mine && <TextArea label="Anything to change or add? (optional)" value={note} onChange={v => setNote(v.slice(0, 1000))} rows={3} />}
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Close" variant="ghost" onClick={onClose} />
            {waits && !mine && <Button label="Ask for a change" isDisabled={!canSend || !note.trim() || !!looksSecret(note)} onClick={() => answer(false)} />}
            {waits && <Button label={mine ? 'Go ahead without waiting' : 'Yes, go ahead'} variant="primary" isDisabled={!canSend || !!looksSecret(note)} onClick={() => answer(true)} />}
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
}

const answered = (p: AiPlan, state: RoomState, myId: string) => {
  if (p.state === 'waiting') return 'Waiting for an answer';
  const who = p.answerBy === myId ? 'You' : nameIn(state, p.answerBy);
  return `${who} ${p.state === 'ok' ? 'said yes' : 'asked for a change'}${p.note ? `: ${p.note}` : ''}`;
};

export function PlansPanel(props: Props) {
  const {state, myId, canSend, send} = props;
  const [open, setOpen] = useState<string | null>(null);
  const [laptop, change] = useLaptopSettings();
  const plans = [...(state.extras?.plans ?? [])].reverse();
  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <StackItem size="fill" style={{minWidth: 220}}>
          <Text color="secondary">An AI posts what it is going to do, and a teammate says yes or asks for a change before any file is touched.</Text>
        </StackItem>
        {laptop && <Button label={laptop.planCheck ? "Stop checking my AI's plans" : "Check my AI's plans first"} size="sm" variant={laptop.planCheck ? 'secondary' : 'primary'} onClick={() => change({planCheck: !laptop.planCheck})} />}
      </HStack>
      {!plans.length && <Text color="secondary">{laptop?.planCheck ? 'No plans yet. Your AI posts one before its next change.' : 'No plans yet. Turn it on, or tell your AI: have your plan checked first.'}</Text>}
      {plans.length > 0 && (
        <List hasDividers>
          {plans.map(p => (
            <ListItem
              key={p.id}
              label={<Text weight="semibold">{p.title}</Text>}
              description={<Text type="supporting" color="secondary" maxLines={2}>{`${p.by === myId ? 'Your AI' : `${nameIn(state, p.by)}'s AI`}. ${answered(p, state, myId)}`}</Text>}
              endContent={
                <HStack gap={2}>
                  <Button label={p.state === 'waiting' && p.by !== myId ? 'Check it' : 'Read'} size="sm" onClick={() => setOpen(p.id)} />
                  {(p.by === myId || state.host === myId) && <Button label="Remove" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'plan_remove', id: p.id})} />}
                </HStack>
              }
            />
          ))}
        </List>
      )}
      <PlanDialog {...props} plan={plans.find(p => p.id === open) ?? null} onClose={() => setOpen(null)} />
    </VStack>
  );
}

/** What my AI is told once its plan has an answer. The plan goes along, in case it was started again since. */
export const planPrompt = (p: AiPlan, who: string) =>
  p.state === 'ok'
    ? `CrewSync: ${who} said yes to your plan "${oneLine(p.title)}".${p.note ? ` They add: ${oneLine(p.note)}.` : ''} Go ahead with it now. The plan was: ${oneLine(p.text).slice(0, 1500)}`
    : `CrewSync: ${who} asked for a change in your plan "${oneLine(p.title)}": ${oneLine(p.note ?? '')}. Adjust the plan and call crewsync post_plan again. The plan was: ${oneLine(p.text).slice(0, 1500)}`;

/** Types the answer to my AI's plan into its terminal, once. */
export function usePlanAnswers(state: RoomState | null, myId: string | undefined, say: (t: string) => void) {
  const waiting = useRef<string | null>(null);
  const plan = myId ? planOf(state?.extras?.plans, myId) : undefined;
  useEffect(() => {
    if (!state || !plan) return;
    if (plan.state === 'waiting') return void (waiting.current = plan.id);
    if (waiting.current !== plan.id) return; // answered before this window was open
    waiting.current = null;
    const who = plan.answerBy === myId ? 'the person you work for' : nameIn(state, plan.answerBy);
    void window.crewsync.feedAi('mine', planPrompt(plan, who)).then(r => say(r.ok ? (plan.state === 'ok' ? `Your AI got a yes for "${plan.title}" and carries on` : 'Your AI is changing its plan') : `Your AI could not be told: ${r.error}`));
  }, [plan?.id, plan?.state]);
}

export function PlanNotices(props: Props) {
  const {state, myId} = props;
  const [open, setOpen] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const told = useRef<Set<string>>(new Set());
  const waiting = (state.extras?.plans ?? []).filter(p => p.state === 'waiting');
  const shown = waiting.filter(p => !hidden.includes(p.id));
  useEffect(() => {
    for (const p of waiting) {
      if (p.by === myId || told.current.has(p.id)) continue;
      told.current.add(p.id);
      if (!document.hasFocus()) popUp(`${nameIn(state, p.by)}'s AI has a plan to check`, {body: p.title});
    }
  }, [waiting.map(p => p.id).join()]);
  return (
    <>
      {shown.length > 0 && (
        <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
          {shown.map(p => (
            <Banner
              key={p.id}
              status="info"
              title={p.by === myId ? 'Your AI waits for a yes to its plan' : `${nameIn(state, p.by)}'s AI has a plan to check`}
              description={p.title}
              collapsible={false}
              endContent={
                <HStack gap={2}>
                  <Button label={p.by === myId ? 'Show the plan' : 'Check the plan'} size="sm" variant={p.by === myId ? 'secondary' : 'primary'} onClick={() => setOpen(p.id)} />
                  <Button label="Hide" size="sm" variant="ghost" onClick={() => setHidden(h => [...h, p.id])} />
                </HStack>
              }
            />
          ))}
        </VStack>
      )}
      <PlanDialog {...props} plan={waiting.find(p => p.id === open) ?? null} onClose={() => setOpen(null)} />
    </>
  );
}

// ---- relay race ----

export const RACE_AT = 90;
/** The limit that is close: the one used most, while it still counts. */
export function closeLimit(l: Limits | null, now: number): {which: 'five' | 'week'; used: number; resets: number | null} | null {
  const all = (['five', 'week'] as const).flatMap(which => {
    const x = l?.[which];
    return x && x.used >= RACE_AT && (!x.resets || x.resets > now) ? [{which, ...x}] : [];
  });
  return all.sort((a, b) => b.used - a.used)[0] ?? null;
}
const at = (t: number | null) => (t ? new Date(t).toLocaleString([], {weekday: 'short', hour: '2-digit', minute: '2-digit'}) : 'later');

/** What the room saw my AI do lately, for a handoff my AI can't write any more. */
export function raceHandoff(state: RoomState, myId: string, to: string): Extract<ClientMessage, {type: 'handoff'}> {
  const me = state.members.find(m => m.id === myId);
  const did = state.log.filter(l => l.by === myId).slice(-8).map(l => l.text);
  const board = (state.board ?? []).find(t => t.owner === myId && t.status === 'doing');
  return {
    type: 'handoff',
    to,
    task: (me?.task ?? board?.title ?? 'Carry on with my work').slice(0, 300),
    done: (did.join('; ') || 'Nothing the room saw').slice(0, 1500),
    next: `${board?.detail ? `${board.detail} ` : ''}Look at how far it really is, then finish it. My AI reached its limit, so nobody else is on it.`.slice(0, 1500),
    files: [...new Set([...(me?.files ?? []), ...state.claims.filter(c => c.owner === myId).map(c => c.path)])].slice(0, 40),
  };
}
const racePrompt = (who: string) =>
  `CrewSync: your plan limit is nearly used up. Stop at a safe point now: leave no half-written file. Then call crewsync hand_off to ${who} with what you were doing, what is done, what is left and the files, and end your turn. Do nothing else.`;

/** Offers to pass the work on when my AI's limit is close. */
export function RaceNotice({state, myId, canSend, send, say}: Props & {say: (t: string) => void}) {
  const [laptop] = useLaptopSettings();
  const [limits, setLimits] = useState<Limits | null>(null);
  const [done, setDone] = useState<string | null>(() => localStorage.getItem('crewsync.race'));
  useEffect(() => {
    void window.crewsync.limits.get().then(setLimits);
    const off = window.crewsync.limits.onChanged(setLimits);
    return () => {
      off();
    };
  }, []);
  const close = laptop?.relayRace ? closeLimit(limits, Date.now()) : null;
  const key = close && `${close.which}-${close.resets}`;
  const me = state.members.find(m => m.id === myId);
  const hasWork = !!me?.task || (state.board ?? []).some(t => t.owner === myId && t.status === 'doing');
  const helpers = state.members.filter(m => m.id !== myId && !m.hasLeft && m.online).sort((a, b) => Number(b.ai?.state === 'idle') - Number(a.ai?.state === 'idle'));
  const finish = useCallback(() => {
    if (key) localStorage.setItem('crewsync.race', key);
    setDone(key);
  }, [key]);
  const pass = (to: string) => {
    const who = nameIn(state, to);
    finish();
    const byItself = () => send(raceHandoff(state, myId, to)) && say(`Passed on to ${who}, with what the room saw your AI do`);
    if (close!.used >= 99) return void byItself();
    void window.crewsync.feedAi('mine', racePrompt(who)).then(r => (r.ok ? say(`Your AI is writing the handoff for ${who}`) : byItself()));
  };
  const isDue = !!close && key !== done && hasWork && helpers.length > 0 && canSend;
  useEffect(() => {
    if (isDue && laptop?.raceAuto) pass(helpers[0].id);
  }, [isDue, laptop?.raceAuto]);
  if (!isDue || laptop?.raceAuto) return null;
  return (
    <VStack paddingInline={4} paddingBlockStart={4}>
      <Banner
        status="warning"
        title={`Your AI has used ${close.used}% of its ${close.which === 'five' ? '5-hour' : 'weekly'} limit`}
        description={`It is full again ${at(close.resets)}. A friend's AI can carry on with "${me?.task ?? 'your work'}".`}
        collapsible={false}
        endContent={
          <HStack gap={2} wrap="wrap">
            {helpers.slice(0, 3).map(h => (
              <Button key={h.id} label={`Pass it to ${h.name}`} size="sm" onClick={() => pass(h.id)} />
            ))}
            <Button label="Not now" size="sm" variant="ghost" onClick={finish} />
          </HStack>
        }
      />
    </VStack>
  );
}

// ---- tell me when ----

type Waiting = Watch & {key: string};
const WATCH_LIMIT = 20;
const store = (roomId: string) => `crewsync.watch.${roomId}`;
const load = (roomId: string): Waiting[] => {
  try {
    return JSON.parse(localStorage.getItem(store(roomId)) ?? '[]') as Waiting[];
  } catch {
    return [];
  }
};
/** Has it happened? A task that was removed can't be finished any more, so that counts too. */
export function hasHappened(w: Pick<Watch, 'kind' | 'id'>, state: RoomState, myId: string, now: number): 'yes' | 'gone' | 'no' {
  if (w.kind === 'task') {
    const t = (state.board ?? []).find(b => b.id === w.id);
    return !t ? 'gone' : t.status === 'done' ? 'yes' : 'no';
  }
  if (w.kind === 'file') return state.claims.some(c => c.path === w.id && c.owner !== myId && c.expiresAt > now) ? 'no' : 'yes';
  const m = state.members.find(p => p.id === w.id && !p.hasLeft);
  return !m ? 'gone' : m.online ? 'yes' : 'no';
}

export function useWatches(state: RoomState | null, myId: string | undefined, isOn: boolean, say: (t: string) => void) {
  const roomId = state?.roomId;
  const [list, setList] = useState<Waiting[]>([]);
  useEffect(() => setList(roomId ? load(roomId) : []), [roomId]);
  const change = useCallback((f: (l: Waiting[]) => Waiting[]) => {
    if (!roomId) return;
    const next = f(load(roomId)).slice(-WATCH_LIMIT);
    localStorage.setItem(store(roomId), JSON.stringify(next));
    setList(next);
  }, [roomId]);
  const now_ = useRef({state, myId});
  now_.current = {state, myId};
  const add = useCallback((w: Omit<Watch, 'at'>) => {
    // With just one task in hand, that is what the waiting is for.
    const mine = (now_.current.state?.board ?? []).filter(t => t.status === 'doing' && t.owner === now_.current.myId && t.id !== w.id);
    change(l => [...l.filter(o => !(o.kind === w.kind && o.id === w.id && o.then === w.then)), {...w, at: Date.now(), key: crypto.randomUUID(), ...(mine.length === 1 ? {during: mine[0].id} : {})}]);
  }, [change]);
  const remove = useCallback((key: string) => change(l => l.filter(w => w.key !== key)), [change]);
  useEffect(() => {
    const off = window.crewsync.limits.onWatch(all => isOn && all.forEach(add));
    return () => {
      off();
    };
  }, [isOn, add]);
  // Claims run out by themselves, without a word from the room.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!list.some(w => w.kind === 'file')) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [list]);
  useEffect(() => {
    if (!state || !myId || !isOn) return;
    for (const w of list) {
      if (isOver(w, state, myId)) {
        remove(w.key);
        return;
      }
      const what = hasHappened(w, state, myId, Date.now());
      if (what === 'no') continue;
      remove(w.key);
      const line = what === 'gone' ? `What you waited for is gone (${w.label})` : `Ready: ${w.label}`;
      popUp('CrewSync', {body: line});
      if (!w.then || Date.now() - w.at > WATCH_FRESH) say(line);
      else void window.crewsync.feedAi('mine', `CrewSync: ${what === 'gone' ? `what you were waiting for will not happen, it was removed from the room: ${oneLine(w.label)}. Tell me, and say what you suggest. You wanted to: ${oneLine(w.then)}` : `${oneLine(w.label)}. You can go on now with: ${oneLine(w.then)}. If that is already done, do nothing and just say so.`}`).then(r => say(r.ok ? `${line}. Your AI carries on.` : line));
      return; // one at a time: the next look has the rest
    }
  }, [state, list, now, isOn]);
  return {list, add, remove};
}

export function WaitingPanel({state, myId, use}: Props & {use: ReturnType<typeof useWatches>}) {
  const [kind, setKind] = useState<Watch['kind']>('task');
  const [id, setId] = useState('');
  const [then, setThen] = useState('');
  const tasks = (state.board ?? []).filter(t => t.status !== 'done').map(t => ({value: t.id, label: t.title}));
  const files = [...new Set(state.claims.filter(c => c.owner !== myId).map(c => normalizePath(c.path)))].map(p => ({value: p, label: p}));
  const people = state.members.filter(m => m.id !== myId && !m.hasLeft && !m.online).map(m => ({value: m.id, label: m.name}));
  const options = kind === 'task' ? tasks : kind === 'file' ? files : people;
  const picked = options.find(o => o.value === id);
  const none = kind === 'task' ? 'No open tasks on the board.' : kind === 'file' ? 'Nobody else holds a file right now.' : 'Everyone is online.';
  return (
    <VStack gap={4}>
      <Text color="secondary">Get told when something is ready, and let your AI carry on by itself. You can also just tell your AI: when Ben's login page is done, connect it.</Text>
      <VStack gap={3} style={{maxWidth: 560}}>
        <Selector label="Tell me when" value={kind} onChange={v => (setKind((v ?? 'task') as Watch['kind']), setId(''))} options={[{value: 'task', label: 'A task is done'}, {value: 'file', label: 'A file is free'}, {value: 'person', label: 'Someone comes online'}]} />
        {options.length ? <Selector label={kind === 'task' ? 'Which task' : kind === 'file' ? 'Which file' : 'Who'} value={id} onChange={v => setId(v ?? '')} options={options} /> : <Text color="secondary">{none}</Text>}
        <TextInput label="Then my AI does this (optional)" value={then} onChange={v => setThen(v.slice(0, 500))} />
        <HStack>
          <Button
            label="Wait for it"
            size="sm"
            variant="primary"
            isDisabled={!picked}
            onClick={() => {
              use.add({kind, id, label: kind === 'task' ? `"${picked!.label}" is done` : kind === 'file' ? `${picked!.label} is free` : `${picked!.label} is online`, then: then.trim()});
              setId('');
              setThen('');
            }}
          />
        </HStack>
      </VStack>
      {use.list.length > 0 && (
        <List hasDividers>
          {use.list.map(w => (
            <ListItem
              key={w.key}
              label={<Text weight="semibold">{`Until ${w.label}`}</Text>}
              description={<Text type="supporting" color="secondary" maxLines={2}>{w.then ? `Then your AI: ${w.then}` : 'Then you get a notice'}</Text>}
              endContent={<Button label="Stop waiting" size="sm" variant="ghost" onClick={() => use.remove(w.key)} />}
            />
          ))}
        </List>
      )}
    </VStack>
  );
}
