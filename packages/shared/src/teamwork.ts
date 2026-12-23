// Group 6: AI pipelines, ask the expert, the summary someone leaves behind, and shared prompts.
// Everything here lives under one optional part of the room's state, so older rooms and apps keep working.
import {isModel, type ModelName} from './models';

export type PipelineStep = {
  to: string; // member id
  task: string;
  model?: ModelName; // a suggestion
  /** waiting: its turn hasn't come. asked: handed over, not taken. stuck: turned down, given back or gone. */
  status: 'waiting' | 'asked' | 'doing' | 'done' | 'stuck';
  handoff?: string; // the handoff that started it; its board task has the same id
  result?: string;
  note?: string; // why it is stuck
  doneAt?: number;
};
export type Pipeline = {
  id: string;
  title: string;
  by: string;
  at: number;
  status: 'running' | 'done' | 'stopped';
  steps: PipelineStep[];
  endedAt?: number;
};

export type ExpertQuestion = {
  id: string;
  from: string;
  to: string;
  question: string;
  why: string; // why this person was chosen
  at: number;
  status: 'open' | 'answered' | 'refused';
  answer?: string;
  answeredAt?: number;
};

export type SharedPrompt = {id: string; title: string; text: string; by: string; at: number};

/** What someone was in the middle of when they left or went offline, from what the room already knew. */
export type Leaving = {
  at: number;
  how: 'left' | 'offline';
  task: string;
  files: string[];
  did: string[]; // log lines since they started it, oldest first
  next?: string; // what was left when they got the task, if a handoff, pipeline or the board said so
  boardId?: string;
  pipeline?: string;
  takenBy?: string;
};

export type TeamworkState = {
  pipelines?: Pipeline[];
  answering?: string[]; // members who let teammates ask their AI
  questions?: ExpertQuestion[];
  prompts?: SharedPrompt[];
  leavings?: Record<string, Leaving>; // by member id
};

export const PIPELINE_STEPS = 8;
export const PROMPT_LIMIT = 60;

export type TeamworkMessage =
  | {type: 'pipeline_start'; title: string; steps: Array<{to: string; task: string; model?: ModelName}>}
  | {type: 'pipeline_stop'; id: string} // whoever started it, or the host
  | {type: 'pipeline_retry'; id: string; to?: string} // hand the stuck step over again, or to someone else
  | {type: 'expert_open'; on: boolean} // teammates may (not) ask my AI
  | {type: 'expert_ask'; to: string; question: string; why: string}
  | {type: 'expert_answer'; id: string; answer?: string; refused?: string}
  | {type: 'prompt_save'; title: string; text: string}
  | {type: 'prompt_remove'; id: string} // whoever saved it, or the host
  | {type: 'take_over'; member: string}; // carry on with what someone who is gone was doing

export function parseTeamwork(m: Record<string, unknown>): TeamworkMessage | null {
  const str = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length <= max && v.trim().length >= min;
  switch (m.type) {
    case 'pipeline_start': {
      const steps = m.steps as Array<{to?: unknown; task?: unknown; model?: unknown} | null>;
      if (!str(m.title, 120) || !Array.isArray(steps) || steps.length < 2 || steps.length > PIPELINE_STEPS) return null;
      if (!steps.every(s => s && str(s.to, 64) && str(s.task, 1000, 3) && (s.model === undefined || isModel(s.model)))) return null;
      return {
        type: 'pipeline_start',
        title: m.title.trim(),
        steps: steps.map(s => ({to: s!.to as string, task: (s!.task as string).trim(), ...(s!.model ? {model: s!.model as ModelName} : {})})),
      };
    }
    case 'pipeline_retry':
      if (!str(m.id, 64) || (m.to !== undefined && !str(m.to, 64))) return null;
      return {type: 'pipeline_retry', id: m.id, ...(m.to ? {to: m.to as string} : {})};
    case 'pipeline_stop':
    case 'prompt_remove':
      return str(m.id, 64) ? {type: m.type, id: m.id} : null;
    case 'expert_open':
      return typeof m.on === 'boolean' ? {type: 'expert_open', on: m.on} : null;
    case 'expert_ask':
      if (!str(m.to, 64) || !str(m.question, 1000, 3) || !str(m.why, 400)) return null;
      return {type: 'expert_ask', to: m.to, question: m.question.trim(), why: m.why};
    case 'expert_answer':
      if (!str(m.id, 64)) return null;
      if (str(m.answer, 6000)) return {type: 'expert_answer', id: m.id, answer: m.answer.trim()};
      return str(m.refused, 300) ? {type: 'expert_answer', id: m.id, refused: m.refused} : null;
    case 'prompt_save':
      return str(m.title, 80) && str(m.text, 4000) ? {type: 'prompt_save', title: m.title.trim(), text: m.text.trim()} : null;
    case 'take_over':
      return str(m.member, 64) ? {type: 'take_over', member: m.member} : null;
    default:
      return null;
  }
}

/** Switches of this group, kept with the room settings on this laptop. Missing means the default. */
export type TeamworkSettings = {
  pipelines?: boolean; // on: show the pipelines (a step still only starts by itself with auto-work on)
  ask?: boolean; // on: show "Ask the expert"
  prompts?: boolean; // on
  catchUp?: boolean; // on
  leaving?: boolean; // on
  costs?: boolean; // on
  answers?: boolean; // OFF: my AI answers teammates' questions
  answersSince?: number;
  answersModel?: ModelName;
  models?: ModelName[]; // none: which suggested models CrewSync may follow on my account
};
