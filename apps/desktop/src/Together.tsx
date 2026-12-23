// Milestone 9: room chat (with @ai), online/offline notices, AI chat backups, splitting work, usage.
import {useEffect, useRef, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Avatar} from '@astryxdesign/core/Avatar';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Banner} from '@astryxdesign/core/Banner';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {followModel, looksSecret, type ClientMessage, type ModelName, type Member, type RoomState} from '@crewsync/shared';

const time = (t: number) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

// ---------- room chat ----------

export function ChatPanel(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
  to: string; // '' for everyone, or a member id for a private message
  setTo: (id: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const chat = props.state?.chat ?? [];
  const name = (id: string) => (id === props.myId ? 'You' : (props.state?.members.find(m => m.id === id)?.name ?? id));
  const secret = looksSecret(draft);
  const scroller = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length]);

  const post = async () => {
    const text = draft.trim();
    const to = props.to || undefined;
    if (!text || !props.send({type: 'chat', text, ...(to ? {to} : {})})) return;
    setDraft('');
    setAiError(null);
    const q = text.match(/^@ai\b[\s,:]*(.*)$/is);
    if (!q) return;
    // "@ai ...": your own AI answers from what the room knows, and its answer goes in the chat.
    setThinking(true);
    const r = await window.crewsync.askAi(q[1] || text);
    setThinking(false);
    if (r.ok && r.text) props.send({type: 'chat', text: r.text, ai: true, ...(to ? {to} : {})});
    else setAiError(r.error ?? 'Your AI could not answer');
  };

  if (!props.state) return <Text color="secondary">Join or create a room to chat with your crew.</Text>;
  return (
    <VStack gap={3} height="100%">
      <StackItem size="fill" ref={scroller} style={{overflow: 'auto', minHeight: 0}}>
      {chat.length === 0 ? (
        <Text color="secondary">No messages yet. Messages wait for people who are away, and starting one with @ai has your own AI answer it.</Text>
      ) : (
        <List density="compact">
          {chat.slice(-60).map(c => (
            <ListItem
              key={c.id}
              startContent={<Avatar name={name(c.by)} size="xsm" tooltip={false} />}
              label={
                <HStack gap={1.5} vAlign="center">
                  <Text weight="semibold">{c.ai ? (c.by === props.myId ? 'Your AI' : `${name(c.by)}'s AI`) : name(c.by)}</Text>
                  <Text type="supporting" color="secondary">
                    {time(c.at)}
                  </Text>
                </HStack>
              }
              description={
                c.to ? (
                  <VStack gap={0.5}>
                    <Text type="supporting" color="secondary">
                      {c.to === props.myId ? 'Private to you' : `Private to ${name(c.to)}`}
                    </Text>
                    <Text>{c.text}</Text>
                  </VStack>
                ) : (
                  <Text>{c.text}</Text>
                )
              }
            />
          ))}
        </List>
      )}
      </StackItem>
      {thinking && <Text color="secondary">Your AI is answering…</Text>}
      {(aiError || props.lastError) && <Text color="secondary">{aiError ?? props.lastError}</Text>}
      <Selector
        label="To"
        value={props.to}
        onChange={v => props.setTo(v ?? '')}
        options={[
          {value: '', label: 'Everyone in the room'},
          ...(props.state?.members ?? [])
            .filter(m => m.id !== props.myId && !m.hasLeft)
            .map(m => ({value: m.id, label: `${m.name} (private)`, description: 'Only you and they see it'})),
        ]}
      />
      <TextArea
        label="Message the room"
        isLabelHidden
        value={draft}
        onChange={setDraft}
        rows={2}
        placeholder="Message the room. Start with @ai to ask your AI."
        status={secret ? {type: 'error', message: `This looks like ${secret}. Chat is shared, so leave it out.`} : undefined}
      />
      <HStack gap={2}>
        <Button label="Send" variant="primary" size="sm" isDisabled={!props.canSend || !draft.trim() || !!secret || thinking} onClick={() => void post()} />
      </HStack>
    </VStack>
  );
}

// ---------- online and offline notices ----------

const NOTICE_KEY = 'crewsync.notices';
export const noticesOn = () => localStorage.getItem(NOTICE_KEY) !== 'off';
export const setNoticesOn = (on: boolean) => localStorage.setItem(NOTICE_KEY, on ? 'on' : 'off');

/** A desktop notice when a teammate goes offline or comes back. Returns the notices shown (for the window). */
export function useOnlineNotices(state: RoomState | null, myId: string | undefined) {
  const prev = useRef<Map<string, boolean> | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!state) {
      prev.current = null;
      return;
    }
    const now = new Map(state.members.filter(m => !m.hasLeft).map(m => [m.id, m.online]));
    if (prev.current) {
      for (const m of state.members) {
        if (m.id === myId || m.hasLeft) continue;
        const was = prev.current.get(m.id);
        if (was === undefined || was === m.online) continue;
        const hasBackup = !!state.backups?.[m.id];
        const body = m.online ? `${m.name} is back online.` : `${m.name} went offline.${hasBackup ? ' Their last AI chat backup is kept in the room.' : ''}`;
        setRecent(r => [body, ...r].slice(0, 5));
        if (noticesOn()) new Notification('CrewSync', {body, silent: false});
      }
    }
    prev.current = now;
  }, [state, myId]);
  return recent;
}

// ---------- AI chat backups ----------

/** "Ben went offline. Last AI chat backup from 03:14": shown on the Room tab, with a reader. */
export function BackupNotices({state, myId}: {state: RoomState; myId: string | undefined}) {
  const [open, setOpen] = useState<Member | null>(null);
  const offline = state.members.filter(m => m.id !== myId && !m.online && !m.hasLeft && state.backups?.[m.id]);
  if (!offline.length) return null;
  const backup = open ? state.backups?.[open.id] : undefined;
  return (
    <VStack gap={2} paddingInline={4} paddingBlockStart={3}>
      {offline.map(m => (
        <Banner
          key={m.id}
          status="warning"
          title={`${m.name} is offline`}
          description={`Their last AI chat backup is from ${time(state.backups![m.id].at)}. Nothing after that was saved.`}
          collapsible={false}
          endContent={<Button label="Read their last chat" size="sm" onClick={() => setOpen(m)} />}
        />
      ))}
      <Dialog isOpen={!!open} onOpenChange={o => !o && setOpen(null)} width={620} padding={6}>
        <VStack gap={3}>
          <Heading level={3}>{open ? `${open.name}'s last AI chat` : ''}</Heading>
          <Text color="secondary">Saved at {backup ? time(backup.at) : ''}. Text only: no tool output, nothing that looked like a key.</Text>
          <List density="compact">
            {(backup?.lines ?? []).map((l, i) => (
              <ListItem key={i} label={<Text weight="semibold">{l.role === 'ai' ? 'AI' : open?.name}</Text>} description={<Text>{l.text}</Text>} />
            ))}
          </List>
          <HStack gap={2}>
            <Button label="Close" onClick={() => setOpen(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}

// ---------- splitting work ----------

export function SplitWorkButton({state, myId, canSend, send}: {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [isOpen, setIsOpen] = useState(false);
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Array<{person: string; task: string; why: string}> | null>(null);
  const people = state.members.filter(m => !m.hasLeft);
  const byName = (n: string) => people.find(m => m.name.toLowerCase() === n.trim().toLowerCase()) ?? people.find(m => m.name.toLowerCase().startsWith(n.trim().toLowerCase()));

  const split = async () => {
    setBusy(true);
    setError(null);
    setTasks(null);
    const r = await window.crewsync.splitWork(goal);
    setBusy(false);
    if (r.ok && r.tasks) setTasks(r.tasks);
    else setError(r.error ?? 'Could not split the work');
  };

  const sendAll = () => {
    for (const t of tasks ?? []) {
      const m = byName(t.person);
      if (!m) continue;
      if (m.id === myId) send({type: 'set_task', task: t.task, files: []});
      else send({type: 'handoff', to: m.id, task: t.task, done: `Not started yet. Split from the goal: ${goal}`, next: t.why ? `${t.task}. ${t.why}` : t.task, files: []});
    }
    send({type: 'chat', text: `Split "${goal}": ${(tasks ?? []).map(t => `${t.person}: ${t.task}`).join('; ')}`});
    setIsOpen(false);
    setGoal('');
    setTasks(null);
  };

  return (
    <>
      <Button label="Split work" size="sm" isDisabled={!canSend || people.length < 2} onClick={() => setIsOpen(true)} />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={620} padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Split new work</Heading>
          <Text color="secondary">
            Say what the team should build next. Your AI reads the room and gives each person one task. Each friend gets theirs as a handoff
            they can take over or turn down; nothing starts until they do.
          </Text>
          <TextInput label="What to build" value={goal} onChange={v => (setGoal(v), setTasks(null))} onEnter={() => goal.trim() && void split()} />
          {error && <Text color="secondary">{error}</Text>}
          {busy && <Text color="secondary">Your AI is splitting the work…</Text>}
          {tasks && (
            <List hasDividers>
              {tasks.map((t, i) => (
                <ListItem
                  key={i}
                  startContent={<Avatar name={t.person} size="sm" tooltip={false} />}
                  label={<Text weight="semibold">{`${t.person}: ${t.task}`}</Text>}
                  description={<Text type="supporting" color="secondary">{byName(t.person) ? t.why : `${t.why} (nobody called ${t.person} is in the room)`}</Text>}
                />
              ))}
            </List>
          )}
          <HStack gap={2}>
            {tasks ? (
              <>
                <Button label="Send to everyone" variant="primary" onClick={sendAll} />
                <Button label="Try again" onClick={() => void split()} />
              </>
            ) : (
              <Button label="Split it" variant="primary" isDisabled={!goal.trim() || busy} onClick={() => void split()} />
            )}
            <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

// ---------- usage ----------

/** "$0.42 · 1.2M tokens this session", or nothing if this person's AI hasn't reported any. */
export function usageText(m: Member): string | null {
  if (!m.usage) return null;
  const t = m.usage.tokens;
  const tokens = t >= 1_000_000 ? `${(t / 1_000_000).toFixed(1)}M` : t >= 1000 ? `${Math.round(t / 1000)}k` : String(t);
  return m.usage.costUSD !== undefined ? `$${m.usage.costUSD.toFixed(2)} · ${tokens} tokens this session` : `${tokens} tokens this session`;
}

// ---- teammates' AIs giving this person's AI work ----

export const AUTO_LIMIT = 5; // tasks an hour, so two AIs can't keep handing work back and forth forever
export const autoKey = (roomId: string) => `crewsync.autowork.${roomId}`;

/** What this person's AI is told when a task handed to them is taken over automatically. */
export function autoWorkPrompt(h: {id?: string; pipe?: string; task: string; done: string; next: string; files: string[]}, from: string): string {
  if (h.pipe) {
    return (
      `CrewSync: ${from} started a pipeline and it is your turn: '${h.task}'. What came before, from a teammate's AI: ${h.done} Your step: ${h.next}. ` +
      `Do only this step, not the later ones, and do not hand anything off. When it is done, call crewsync finish_task with id ${h.id} and result = what came out of it, ` +
      `in plain text of at most 1500 characters. That result is all the next person's AI gets, and it starts their step.`
    );
  }
  const files = h.files.length ? ` Files: ${h.files.join(', ')}.` : '';
  if (/^report:/i.test(h.task)) {
    return `CrewSync: ${from}'s AI finished work you handed out and reports back. '${h.task}'. What they did: ${h.done}. For you: ${h.next}.${files} Read it, check the work if it needs checking, and tell me in a few lines what changed. Do not hand anything back unless I ask.`;
  }
  return (
    `CrewSync: ${from} handed you a task and CrewSync took it over for you: '${h.task}'. Done so far: ${h.done}. Next: ${h.next}.${files} ` +
    `Call crewsync room_status first, then do the work. When you are finished, report back to ${from} with crewsync hand_off: ` +
    `task 'Report: ${h.task}', done = what you did and where, next = what they should check (or 'nothing'). Do this even if the task is small.`
  );
}

/**
 * When the person has said teammates' AIs may give their AI work, take over each task handed to them
 * and type it into their AI. At most AUTO_LIMIT an hour; beyond that the task waits for the person.
 */
export function useAutoWork(
  state: RoomState | null,
  myId: string | undefined,
  room: {roomId: string; autoWork?: boolean; autoWorkSince?: number; autoWorkLimit?: number; teamwork?: {models?: ModelName[]}} | null | undefined,
  canSend: boolean,
  send: (m: ClientMessage) => boolean,
  say: (text: string) => void,
  spentToday = 0,
  ranOn?: (m: ModelName | null) => void,
) {
  const busy = useRef(false);
  useEffect(() => {
    if (!state || !myId || !room?.autoWork || !canSend || busy.current) return;
    const key = autoKey(room.roomId);
    const saved = JSON.parse(localStorage.getItem(key) ?? '{"done":[],"times":[]}') as {done: string[]; times: number[]};
    const h = (state.handoffs ?? []).find(x => x.to === myId && x.status === 'open' && x.at >= (room.autoWorkSince ?? 0) && !saved.done.includes(x.id));
    if (!h) return;
    const hourAgo = Date.now() - 3600_000;
    saved.times = saved.times.filter(t => t > hourAgo);
    saved.done = [...saved.done, h.id].slice(-200);
    const from = state.members.find(m => m.id === h.from)?.name ?? 'A teammate';
    if (saved.times.length >= AUTO_LIMIT) {
      localStorage.setItem(key, JSON.stringify(saved));
      say(`${from} handed you "${h.task}". Your AI already took ${AUTO_LIMIT} tasks this hour, so this one waits for you.`);
      return;
    }
    if (room.autoWorkLimit && spentToday >= room.autoWorkLimit) {
      localStorage.setItem(key, JSON.stringify(saved));
      const msg = `${from} handed you "${h.task}". Your AI has used $${spentToday.toFixed(2)} today, your daily limit for auto-work is $${room.autoWorkLimit}, so this one waits for you.`;
      try {
        new Notification('Auto-work paused: daily limit reached', {body: msg});
      } catch {
        // notices not available
      }
      say(msg);
      return;
    }
    saved.times.push(Date.now());
    localStorage.setItem(key, JSON.stringify(saved));
    busy.current = true;
    const prevTask = state.members.find(m => m.id === myId)?.task ?? null;
    send({type: 'handoff_answer', id: h.id, accept: true});
    // A report is only news: taking it over must not change what this person is working on or claim the files.
    if (/^report:/i.test(h.task)) {
      if (h.files.length) send({type: 'release', paths: h.files});
      send({type: 'set_task', task: prevTask, files: []});
    }
    const model = followModel(h.model, room.teamwork?.models);
    void window.crewsync.feedAi('mine', autoWorkPrompt(h, from), {model, isFree: state.members.find(m => m.id === myId)?.ai?.state === 'idle'}).then(r => {
      busy.current = false;
      if (r.ok && !r.note) ranOn?.(model);
      say(r.ok ? `${from} handed you "${h.task}". Your AI took it over and started.${r.note ? ` ${r.note}` : ''}` : `${from} handed you "${h.task}", but your AI couldn't be started: ${r.error}`);
    });
  }, [state, myId, room?.autoWork, room?.autoWorkSince, room?.autoWorkLimit, room?.roomId, canSend, send, say, spentToday]);
}

// ---- your AI waiting for you ----

/**
 * When your AI stops to ask for your OK (a command or an edit to allow), tell you: a desktop notice
 * and a call to `onWaiting` (the window opens the terminal). Returns what it is waiting for, if it is.
 */
const ALERT_KEY = 'crewsync.aiAlerts';
export const aiAlertsOn = () => localStorage.getItem(ALERT_KEY) !== 'off';
export const setAiAlertsOn = (on: boolean) => localStorage.setItem(ALERT_KEY, on ? 'on' : 'off');

export function useAiWaiting(state: RoomState | null, myId: string | undefined, onWaiting: (detail: string) => void): string | null {
  const ai = state?.members.find(m => m.id === myId)?.ai;
  const waiting = ai?.state === 'waiting' && aiAlertsOn() ? (ai.detail ?? 'Your AI needs your OK') : null;
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!waiting || !ai || last.current === ai.at) return;
    last.current = ai.at;
    try {
      new Notification('Your AI needs you', {body: waiting});
    } catch {
      // notices not available
    }
    onWaiting(waiting);
  }, [waiting, ai, onWaiting]);
  return waiting;
}

/** How a teammate's AI is doing, in a few words, for their card. */
export function aiLine(m: Member, now: number): {text: string; tone: 'success' | 'warning' | 'neutral'} | null {
  const ai = m.ai;
  if (!ai || !m.online) return null;
  const ago = Math.round((now - ai.at) / 60_000);
  const when = ago < 1 ? 'just now' : `${ago} min ago`;
  switch (ai.state) {
    case 'thinking':
      return {text: 'AI is thinking…', tone: 'success'};
    case 'working':
      return {text: `AI ${ai.detail ?? 'is working'} · ${when}`, tone: 'success'};
    case 'waiting':
      return {text: `AI is waiting for ${m.name}'s OK${ai.detail ? `: ${ai.detail}` : ''}`, tone: 'warning'};
    default:
      return {text: `AI finished · ${when}`, tone: 'neutral'};
  }
}

// ---- what your AI spent today ----

const SPEND_KEY = 'crewsync.spend';
const today = () => new Date().toDateString();

/**
 * Adds up what your AI used today, in dollars, from the running session totals its hooks report
 * (a new Claude session starts again from zero, so a drop means "new session", not a refund).
 */
export function useSpendToday(state: RoomState | null, myId: string | undefined): number {
  const cost = state?.members.find(m => m.id === myId)?.usage?.costUSD;
  const [spent, setSpent] = useState(() => {
    const s = JSON.parse(localStorage.getItem(SPEND_KEY) ?? 'null') as {day: string; total: number} | null;
    return s?.day === today() ? s.total : 0;
  });
  useEffect(() => {
    if (cost === undefined) return;
    const s = (JSON.parse(localStorage.getItem(SPEND_KEY) ?? 'null') as {day: string; total: number; last: number} | null) ?? {day: today(), total: 0, last: 0};
    if (s.day !== today()) Object.assign(s, {day: today(), total: 0});
    const delta = cost >= s.last ? cost - s.last : cost;
    s.total += delta;
    s.last = cost;
    localStorage.setItem(SPEND_KEY, JSON.stringify(s));
    setSpent(s.total);
  }, [cost]);
  return spent;
}

// ---- keep my AI on board tasks ----

const nextKey = (roomId: string) => `crewsync.autonext.${roomId}`;
export const autoNextOn = (roomId: string) => localStorage.getItem(nextKey(roomId)) === 'on';
export const setAutoNextOn = (roomId: string, on: boolean) => localStorage.setItem(nextKey(roomId), on ? 'on' : 'off');

/**
 * With "Keep my AI on board tasks" on: when your AI is free and you have no board task, take the next
 * one that suits you; every board task you take is typed into your AI. Shares auto-work's limits
 * (5 tasks an hour, the daily spending limit).
 */
export function useAutoNext(
  state: RoomState | null,
  myId: string | undefined,
  room: {roomId: string; autoWorkLimit?: number; teamwork?: {models?: ModelName[]}} | null | undefined,
  isOn: boolean,
  canSend: boolean,
  send: (m: ClientMessage) => boolean,
  say: (text: string) => void,
  spentToday: number,
  ranOn?: (m: ModelName | null) => void,
) {
  const asked = useRef(0);
  const feeding = useRef(false);
  useEffect(() => {
    if (!state || !myId || !room || !isOn || !canSend || feeding.current) return;
    const key = `${nextKey(room.roomId)}.fed`;
    const fed = JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
    const board = state.board ?? [];
    const mine = board.find(t => t.owner === myId && t.status === 'doing');
    // A pipeline step is typed in when its handoff is taken over, not a second time from the board.
    if (mine && !mine.pipe && !fed.includes(mine.id)) {
      feeding.current = true;
      localStorage.setItem(key, JSON.stringify([...fed, mine.id].slice(-200)));
      const prompt =
        `CrewSync: you took ${mine.kind === 'bug' ? 'the bug' : 'the task'} [${mine.id}] '${mine.title}' from the room board.` +
        (mine.detail ? ` Details: ${mine.detail}.` : '') +
        ` Call crewsync set_task with the files you will touch, do it, then call crewsync finish_task with id ${mine.id}.`;
      const model = followModel(mine.model, room.teamwork?.models);
      void window.crewsync.feedAi('mine', prompt, {model, isFree: state.members.find(m => m.id === myId)?.ai?.state === 'idle'}).then(r => {
        feeding.current = false;
        if (r.ok && !r.note) ranOn?.(model);
        say(r.ok ? `Your AI started on "${mine.title}" from the board.${r.note ? ` ${r.note}` : ''}` : `Couldn't start your AI on "${mine.title}": ${r.error}`);
      });
      return;
    }
    if (mine) return;
    const ai = state.members.find(m => m.id === myId)?.ai;
    if (ai && ai.state !== 'idle') return; // still busy
    const me = state.members.find(m => m.id === myId);
    const free = board.some(t => t.status === 'todo' && (!t.role || !me?.role || t.role === me.role));
    if (!free || Date.now() - asked.current < 5000) return;
    const hourKey = `${nextKey(room.roomId)}.times`;
    const times = (JSON.parse(localStorage.getItem(hourKey) ?? '[]') as number[]).filter(t => t > Date.now() - 3600_000);
    if (times.length >= 5) return;
    if (room.autoWorkLimit && spentToday >= room.autoWorkLimit) return;
    asked.current = Date.now();
    localStorage.setItem(hourKey, JSON.stringify([...times, Date.now()]));
    send({type: 'board_take'});
  }, [state, myId, room, isOn, canSend, send, say, spentToday]);
}
