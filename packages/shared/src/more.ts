// Plans a crew checks before an AI starts, and changes explained in plain words.

/** What someone's AI wants to do. It waits until a teammate says yes, or its own person says to go ahead. */
export type AiPlan = {id: string; by: string; title: string; text: string; at: number; state: 'waiting' | 'ok' | 'change'; answerBy?: string; answeredAt?: number; note?: string};
/** A finished change in words anyone understands. */
export type Told = {id: string; by: string; text: string; files: string[]; at: number};

/** "Trade tasks with me": waits for the other person's yes. Both sides write where they are. */
export type Swap = {
  id: string;
  from: string;
  to: string;
  at: number;
  state: 'waiting' | 'yes' | 'no';
  /** The two tasks as they were when it was asked, so nobody agrees to something else. */
  task: string;
  forTask: string;
  note: string;
  answer?: string;
  answeredAt?: number;
};
export const SWAP_NOTE = 1500;
export const SWAP_LIMIT = 20;

export const PLAN_TEXT = 4000;
export const PLAN_LIMIT = 20;
export const TOLD_TEXT = 700;
export const TOLD_LIMIT = 60;

export type MoreMessage =
  | {type: 'plan_post'; title: string; text: string} // a newer plan replaces my waiting one
  | {type: 'plan_answer'; id: string; ok: boolean; note?: string}
  | {type: 'plan_remove'; id: string} // whoever posted it, or the host
  | {type: 'told_add'; text: string; files: string[]}
  | {type: 'told_remove'; id: string}
  | {type: 'swap_ask'; to: string; note: string}
  | {type: 'swap_answer'; id: string; ok: boolean; note?: string}; // the one who asked can take it back with ok: false

const TYPES = ['plan_post', 'plan_answer', 'plan_remove', 'told_add', 'told_remove', 'swap_ask', 'swap_answer'];
export const isMore = (m: {type: string}): m is MoreMessage => TYPES.includes(m.type);

export function parseMore(m: Record<string, unknown>): MoreMessage | null {
  const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !!v.trim();
  switch (m.type) {
    case 'plan_post':
      return str(m.title, 120) && str(m.text, PLAN_TEXT) ? {type: 'plan_post', title: m.title.trim(), text: m.text.trim()} : null;
    case 'plan_answer':
      if (!str(m.id, 64) || typeof m.ok !== 'boolean' || (m.note !== undefined && !str(m.note, 1000))) return null;
      return {type: 'plan_answer', id: m.id, ok: m.ok, ...(m.note ? {note: (m.note as string).trim()} : {})};
    case 'plan_remove':
    case 'told_remove':
      return str(m.id, 64) ? {type: m.type, id: m.id} : null;
    case 'told_add':
      if (!str(m.text, TOLD_TEXT) || !Array.isArray(m.files) || m.files.length > 40 || !m.files.every(f => str(f, 400))) return null;
      return {type: 'told_add', text: m.text.trim(), files: m.files as string[]};
    case 'swap_ask':
      return str(m.to, 64) && str(m.note, SWAP_NOTE) ? {type: 'swap_ask', to: m.to, note: m.note.trim()} : null;
    case 'swap_answer':
      if (!str(m.id, 64) || typeof m.ok !== 'boolean' || (m.note !== undefined && !str(m.note, SWAP_NOTE))) return null;
      return {type: 'swap_answer', id: m.id, ok: m.ok, ...(m.note ? {note: (m.note as string).trim()} : {})};
    default:
      return null;
  }
}

/** The newest plan of this person's AI, which decides whether it may change files. */
export const planOf = (plans: AiPlan[] | undefined, id: string) => plans?.findLast(p => p.by === id);
