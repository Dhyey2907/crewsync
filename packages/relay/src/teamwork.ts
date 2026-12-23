// The room's rules for pipelines, expert questions, shared prompts and unfinished work (group 6).
// Works on the plain room state, like room-core, so it runs in tests without Cloudflare.
import {looksSecret, PROMPT_LIMIT, type Leaving, type Member, type Pipeline, type RoomState, type TeamworkMessage} from '@crewsync/shared';

type Tools = {newId: () => string; log: (by: string, text: string) => void};
const PIPELINES = 30;
const QUESTIONS = 40;
const OPEN_QUESTIONS = 3; // one person may have this many waiting for the same teammate

const nameOf = (state: RoomState, id: string) => state.members.find(m => m.id === id)?.name ?? 'Someone';
const isHere = (state: RoomState, id: string) => state.members.some(m => m.id === id && !m.hasLeft);

/** Hand step i to its person as a normal handoff, with what the step before it left. */
function askStep(state: RoomState, p: Pipeline, i: number, now: number, tools: Tools) {
  const step = p.steps[i];
  delete step.note;
  if (!isHere(state, step.to)) {
    step.status = 'stuck';
    step.note = `${nameOf(state, step.to)} is not in the room`;
    return;
  }
  const prev = p.steps[i - 1];
  const id = tools.newId();
  step.status = 'asked';
  step.handoff = id;
  state.handoffs.push({
    id,
    from: p.by,
    to: step.to,
    task: `${p.title}, step ${i + 1} of ${p.steps.length}`,
    done: prev ? `${nameOf(state, prev.to)}'s step gave: ${prev.result}` : 'Nothing yet, this is the first step.',
    next: step.task,
    files: [],
    status: 'open',
    at: now,
    pipe: p.id,
    ...(step.model ? {model: step.model} : {}),
  });
  tools.log(p.by, `passed step ${i + 1} of "${p.title}" to ${nameOf(state, step.to)}`);
}

function stop(state: RoomState, p: Pipeline, now: number) {
  p.status = 'stopped';
  p.endedAt = now;
  for (const h of state.handoffs) {
    if (h.pipe === p.id && h.status === 'open') Object.assign(h, {status: 'declined', answeredAt: now});
  }
}

/**
 * Moves every running pipeline on after a change on the board or in the handoffs: a taken handoff becomes
 * a board task with the same id, a finished board task starts the next step, and a step that was turned
 * down, given back or removed is stuck until someone hands it over again.
 */
export function syncPipelines(state: RoomState, now: number, tools: Tools) {
  for (const p of state.teamwork?.pipelines ?? []) {
    if (p.status !== 'running') continue;
    if (!isHere(state, p.by)) {
      stop(state, p, now);
      continue;
    }
    const i = p.steps.findIndex(s => s.status !== 'done');
    const step = p.steps[i];
    if (!step) continue;
    if (step.status === 'waiting') askStep(state, p, i, now, tools);
    if (step.status === 'asked') {
      const h = state.handoffs.find(x => x.id === step.handoff);
      if (h?.status === 'accepted') {
        step.status = 'doing';
        (state.board ??= []).push({
          id: h.id,
          title: h.task,
          detail: step.task,
          kind: 'task',
          status: 'doing',
          owner: step.to,
          by: p.by,
          at: now,
          pipe: p.id,
          ...(step.model ? {model: step.model} : {}),
        });
      } else if (!h || h.status === 'declined') {
        step.status = 'stuck';
        step.note = `${nameOf(state, step.to)} did not take it`;
      }
    }
    if (step.status !== 'doing') continue;
    const t = state.board?.find(x => x.id === step.handoff);
    if (t?.owner) step.to = t.owner; // someone may have taken it over
    if (t?.status === 'done') {
      Object.assign(step, {status: 'done', doneAt: now, result: t.result ?? 'Marked done, with no result written down.'});
      if (i + 1 < p.steps.length) askStep(state, p, i + 1, now, tools);
      else {
        p.status = 'done';
        p.endedAt = now;
        tools.log(p.by, `finished: the pipeline ${p.title}`);
      }
    } else if (!t || t.status === 'todo') {
      // Off the board, so nobody else's AI picks it up out of order.
      state.board = (state.board ?? []).filter(x => x.id !== step.handoff);
      step.status = 'stuck';
      step.note = `${nameOf(state, step.to)} gave it back`;
    }
  }
}

/** Remember what someone was in the middle of, before the room forgets it. Call it while their task is still set. */
export function captureLeaving(state: RoomState, m: Member, how: Leaving['how'], now: number) {
  const answering = state.teamwork?.answering;
  if (how === 'left' && answering) state.teamwork!.answering = answering.filter(x => x !== m.id);
  const board = state.board?.find(t => t.owner === m.id && t.status === 'doing');
  const task = board?.title ?? m.task;
  if (!task) return;
  const old = state.teamwork?.leavings?.[m.id];
  if (old && !old.takenBy && how === 'left') {
    Object.assign(old, {how, at: now}); // they went offline first, and left (or were removed) later
    return;
  }
  const mine = state.log.filter(l => l.by === m.id);
  const started = mine.findLastIndex(l => l.text.endsWith(`: ${task}`) || l.text.startsWith(`took over "${task}"`));
  const did = mine.slice(started + 1).filter(l => !/^(joined|went offline|left the room|started: |took |passed step|is now)/.test(l.text));
  const handed = state.handoffs.findLast(h => h.to === m.id && h.status === 'accepted' && h.task === task);
  const next = handed?.next ?? board?.detail;
  ((state.teamwork ??= {}).leavings ??= {})[m.id] = {
    at: now,
    how,
    task,
    files: [...new Set([...m.files, ...state.claims.filter(c => c.owner === m.id).map(c => c.path)])].slice(0, 30),
    did: [...new Set(did.map(l => l.text))].slice(-12),
    ...(next ? {next} : {}),
    ...(board ? {boardId: board.id} : {}),
    ...(board?.pipe ? {pipeline: board.pipe} : {}),
  };
}

/** One teamwork message. Returns why it was refused, or null when it was done. */
export function handleTeamwork(state: RoomState, me: Member, msg: TeamworkMessage, now: number, tools: Tools): string | null {
  const t = (state.teamwork ??= {});
  const isHost = state.host === me.id;
  switch (msg.type) {
    case 'pipeline_start': {
      const secret = looksSecret([msg.title, ...msg.steps.map(s => s.task)].join('\n'));
      if (secret) return `Not started: it looks like it contains ${secret}.`;
      if (!msg.steps.every(s => isHere(state, s.to))) return 'Everyone in a pipeline has to be in the room';
      const all = (t.pipelines ??= []);
      if (all.filter(p => p.status === 'running').length >= 10) return 'Ten pipelines are running already. Stop one first.';
      all.push({id: tools.newId(), title: msg.title, by: me.id, at: now, status: 'running', steps: msg.steps.map(s => ({...s, status: 'waiting' as const}))});
      while (all.length > PIPELINES) all.splice(all.findIndex(p => p.status !== 'running'), 1);
      tools.log(me.id, `started the pipeline: ${msg.title}`);
      return null; // the first step is handed over by syncPipelines
    }
    case 'pipeline_stop':
    case 'pipeline_retry': {
      const p = t.pipelines?.find(x => x.id === msg.id);
      if (!p || p.status !== 'running') return 'That pipeline is not running';
      if (p.by !== me.id && !isHost) return 'Only whoever started the pipeline, or the host, can do that';
      if (msg.type === 'pipeline_stop') {
        stop(state, p, now);
        tools.log(me.id, `stopped the pipeline: ${p.title}`);
        return null;
      }
      const i = p.steps.findIndex(s => s.status !== 'done');
      if (p.steps[i]?.status !== 'stuck') return 'That step is not stuck';
      if (msg.to && !isHere(state, msg.to)) return 'That person is not in the room';
      if (msg.to) p.steps[i].to = msg.to;
      askStep(state, p, i, now, tools);
      return null;
    }
    case 'expert_open':
      t.answering = [...(t.answering ?? []).filter(x => x !== me.id), ...(msg.on ? [me.id] : [])];
      return null;
    case 'expert_ask': {
      if (msg.to === me.id) return 'That is you. Ask your own AI instead.';
      if (!isHere(state, msg.to)) return 'That person is not in the room';
      if (!t.answering?.includes(msg.to)) return `${nameOf(state, msg.to)} does not let teammates ask their AI`;
      const secret = looksSecret(`${msg.question}\n${msg.why}`);
      if (secret) return `Not asked: it looks like it contains ${secret}.`;
      const all = (t.questions ??= []);
      if (all.filter(q => q.from === me.id && q.to === msg.to && q.status === 'open').length >= OPEN_QUESTIONS) return 'You already have three questions waiting for them';
      all.push({id: tools.newId(), from: me.id, to: msg.to, question: msg.question, why: msg.why, at: now, status: 'open'});
      if (all.length > QUESTIONS) all.shift();
      tools.log(me.id, `asked ${nameOf(state, msg.to)}'s AI: ${msg.question.slice(0, 120)}`);
      return null;
    }
    case 'expert_answer': {
      const q = t.questions?.find(x => x.id === msg.id);
      if (!q || q.to !== me.id || q.status !== 'open') return 'No open question for you with that id';
      const secret = msg.answer ? looksSecret(msg.answer) : null;
      const refused = secret ? `The answer looked like it contained ${secret}, so it was not sent.` : msg.refused;
      Object.assign(q, {status: refused ? 'refused' : 'answered', answer: refused ?? msg.answer, answeredAt: now});
      if (!refused) tools.log(me.id, `had their AI answer ${nameOf(state, q.from)}'s question`);
      return null;
    }
    case 'prompt_save': {
      const secret = looksSecret(`${msg.title}\n${msg.text}`);
      if (secret) return `Not saved: it looks like it contains ${secret}.`;
      const all = (t.prompts ??= []);
      if (all.length >= PROMPT_LIMIT) return `The room keeps ${PROMPT_LIMIT} prompts. Remove one first.`;
      all.push({id: tools.newId(), title: msg.title, text: msg.text, by: me.id, at: now});
      tools.log(me.id, `shared a prompt: ${msg.title}`);
      return null;
    }
    case 'prompt_remove': {
      const p = t.prompts?.find(x => x.id === msg.id);
      if (!p) return 'That prompt is gone';
      if (p.by !== me.id && !isHost) return 'Only whoever saved it, or the host, can remove it';
      t.prompts = t.prompts!.filter(x => x !== p);
      return null;
    }
    case 'take_over': {
      const gone = state.members.find(m => m.id === msg.member);
      const left = t.leavings?.[msg.member];
      if (!gone || !left || gone.id === me.id) return 'Nothing of theirs is waiting';
      if (left.takenBy) return `${nameOf(state, left.takenBy)} already took it over`;
      if (gone.online && !gone.hasLeft) return `${gone.name} is back, ask them`;
      left.takenBy = me.id;
      const p = t.pipelines?.find(x => x.id === left.pipeline && x.status === 'running');
      const i = p?.steps.findIndex(s => s.status !== 'done') ?? -1;
      if (p && p.steps[i]?.status === 'stuck') {
        // Their step went back when they left: it comes to the new person as the pipeline's handoff.
        p.steps[i].to = me.id;
        askStep(state, p, i, now, tools);
        return null;
      }
      const b = state.board?.find(x => x.id === left.boardId);
      if (b?.status === 'done' || (b?.owner && b.owner !== gone.id)) return 'Someone else already did or took that task';
      if (b) Object.assign(b, {status: 'doing', owner: me.id});
      for (const c of state.claims) if (c.owner === gone.id) c.owner = me.id;
      Object.assign(me, {task: left.task, files: [...left.files]});
      Object.assign(gone, {task: null, files: []});
      tools.log(me.id, `took over "${left.task}" from ${gone.name}`);
      return null;
    }
  }
}
