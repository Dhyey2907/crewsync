// Shared skills, lending an AI, the stuck alarm, the project tour, the drawing board, and calls.
// Calls and screens go straight between laptops: the room only passes along how to connect, and keeps nothing.

/** Something one AI was taught, that every AI in the room can look up. */
import {isMore, parseMore, type MoreMessage, type AiPlan, type Swap, type Told} from './more';
import {isPictureId} from './pictures';

export type Skill = {id: string; title: string; text: string; by: string; at: number};
/** `from` lets `to` give their AI work without being asked each time, until `until`. It runs on `from`'s laptop. */
export type Lend = {id: string; from: string; to: string; at: number; until: number};
/** A short guided tour of the project for someone new. */
export type Tour = {text: string; by: string; at: number};
export type Stroke = {
  id: string;
  by: string;
  tool: 'pen' | 'line' | 'box' | 'text';
  color: DrawColor;
  /** x, y, x, y… on a board of DRAW_WIDTH by DRAW_HEIGHT. */
  points: number[];
  text?: string;
};
/** A logo or picture for every AI in the room. `id` names its content; the picture itself goes from laptop to laptop. */
export type ShelfImage = {id: string; name: string; by: string; at: number};
export type ExtrasState = {skills?: Skill[]; lends?: Lend[]; tour?: Tour; drawing?: Stroke[]; shelf?: ShelfImage[]; plans?: AiPlan[]; told?: Told[]; swaps?: Swap[]};

export const SKILL_LIMIT = 20;
export const SHELF_LIMIT = 30;
export const SKILL_TEXT = 4000;
export const TOUR_TEXT = 8000;
export const STROKE_LIMIT = 400;
/** All lines together, so the drawing stays quick to send. */
export const DRAWING_POINTS = 12_000;
export const STROKE_POINTS = 300; // numbers, so 150 places
export const DRAW_WIDTH = 1600;
export const DRAW_HEIGHT = 1000;
export const DRAW_COLORS = ['ink', 'red', 'green', 'blue', 'orange'] as const;
export type DrawColor = (typeof DRAW_COLORS)[number];
export const LEND_MINUTES = [30, 60, 120] as const;

export type ExtrasMessage =
  | MoreMessage
  | {type: 'skill_save'; title: string; text: string; id?: string} // with an id: a newer version of it
  | {type: 'skill_remove'; id: string} // whoever shared it, or the host
  | {type: 'lend_start'; to: string; minutes: number}
  | {type: 'lend_stop'; id: string} // either of the two, any time
  | {type: 'ai_stuck'; text: string}
  | {type: 'ai_unstuck'}
  | {type: 'tour_save'; text: string}
  | {type: 'tour_clear'}
  | {type: 'draw_add'; stroke: Omit<Stroke, 'id' | 'by'>}
  | {type: 'draw_undo'} // my newest one
  | {type: 'draw_clear'}
  | {type: 'shelf_add'; id: string; name: string} // the same picture again: a new name
  | {type: 'shelf_remove'; id: string}; // whoever put it there, or the host

const TYPES = ['skill_save', 'skill_remove', 'lend_start', 'lend_stop', 'ai_stuck', 'ai_unstuck', 'tour_save', 'tour_clear', 'draw_add', 'draw_undo', 'draw_clear', 'shelf_add', 'shelf_remove'];
export const isExtras = (m: {type: string}): m is ExtrasMessage => TYPES.includes(m.type) || isMore(m);

export function parseExtras(m: Record<string, unknown>): ExtrasMessage | null {
  const str = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length <= max && v.trim().length >= min;
  switch (m.type) {
    case 'skill_save':
      if (!str(m.title, 80) || !str(m.text, SKILL_TEXT) || (m.id !== undefined && !str(m.id, 64))) return null;
      return {type: 'skill_save', title: m.title.trim(), text: m.text.trim(), ...(m.id ? {id: m.id as string} : {})};
    case 'skill_remove':
    case 'lend_stop':
      return str(m.id, 64) ? {type: m.type, id: m.id} : null;
    case 'shelf_add':
      return isPictureId(m.id) && str(m.name, 60) ? {type: 'shelf_add', id: m.id, name: m.name.trim()} : null;
    case 'shelf_remove':
      return isPictureId(m.id) ? {type: 'shelf_remove', id: m.id} : null;
    case 'lend_start':
      return str(m.to, 64) && (LEND_MINUTES as readonly unknown[]).includes(m.minutes) ? {type: 'lend_start', to: m.to, minutes: m.minutes as number} : null;
    case 'ai_stuck':
      return str(m.text, 200) ? {type: 'ai_stuck', text: m.text.trim()} : null;
    case 'tour_save':
      return str(m.text, TOUR_TEXT) ? {type: 'tour_save', text: m.text.trim()} : null;
    case 'ai_unstuck':
    case 'tour_clear':
    case 'draw_undo':
    case 'draw_clear':
      return {type: m.type};
    case 'draw_add': {
      const s = m.stroke as Record<string, unknown> | undefined;
      if (!s || !['pen', 'line', 'box', 'text'].includes(s.tool as string) || !(DRAW_COLORS as readonly unknown[]).includes(s.color)) return null;
      const p = s.points;
      if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > STROKE_POINTS || !p.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
      if (s.tool === 'text' ? !str(s.text, 200) : p.length < 4) return null;
      const points = p.map((n: number, i) => Math.round(Math.min(Math.max(n, 0), i % 2 ? DRAW_HEIGHT : DRAW_WIDTH)));
      return {type: 'draw_add', stroke: {tool: s.tool as Stroke['tool'], color: s.color as DrawColor, points, ...(s.tool === 'text' ? {text: (s.text as string).trim()} : {})}};
    }
    default:
      return parseMore(m);
  }
}

/** The loan that lets `borrower` use `lender`'s AI right now. */
export const lendOf = (extras: ExtrasState | undefined, lender: string, borrower: string, now: number) =>
  extras?.lends?.find(l => l.from === lender && l.to === borrower && l.until > now);

/** The file name an image from the shelf has on every laptop. */
export const shelfFile = (name: string, id: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image'}-${id.slice(0, 6)}`;

/** What the drawing says in words, for an AI that can't open the picture. */
export const drawingText = (strokes: Stroke[]) => strokes.filter(s => s.text).map(s => s.text!);

/** Calls: who is in, and what two laptops need to find each other. Passed along, never stored. */
export type CallMessage =
  | {kind: 'call'; step: 'in' | 'out' | 'who'; screen?: boolean}
  | {kind: 'call-signal'; description?: {type: string; sdp: string}; candidate?: Record<string, unknown> | null};
