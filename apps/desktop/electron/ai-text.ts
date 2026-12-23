// Small rules for text that goes to the person's AI or terminal, kept apart from Electron so tests can use them.
import {isModel, type ModelName, type TeamworkSettings} from '@crewsync/shared';

/** Quotes a text for PowerShell, which ends a quoted text at curly single quotes too, so those are doubled as well. */
export const psQuote = (s: string) => `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;

/** One line without control characters: a teammate's text must not be able to press keys in a terminal. */
// eslint-disable-next-line no-control-regex
export const oneLine = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();

/** The --model part of a start: the chosen model replaces one set in CREWSYNC_AI_ARGS. */
export function withModel(extra: string, model?: ModelName | null): string {
  if (!model) return extra;
  return `${extra.replace(/\s*--model[ =]\S+/g, '')} --model ${model}`;
}

/** The session id Claude Code prints when it exits ("claude --resume <id>"). */
export const resumeId = (tail: string) => tail.match(/--resume\s+"?([0-9a-f]{8}-[0-9a-f-]{27})/i)?.[1];

/** A question on screen (trust this folder, allow this command) would take typed text as its answer. */
export const isAsking = (tail: string) => /trust this folder|Do you want to|Enter to confirm|Esc to cancel/i.test(tail.slice(-700));

const SWITCHES = ['pipelines', 'ask', 'prompts', 'catchUp', 'leaving', 'costs', 'answers'] as const;
export function cleanSettings(c: TeamworkSettings): TeamworkSettings {
  const out: TeamworkSettings = {};
  for (const k of SWITCHES) if (typeof c[k] === 'boolean') out[k] = c[k];
  if (c.answers === true) out.answersSince = Date.now(); // questions from before are not answered
  if ('answersModel' in c) out.answersModel = isModel(c.answersModel) ? c.answersModel : undefined;
  if (Array.isArray(c.models)) out.models = c.models.filter(isModel);
  return out;
}
