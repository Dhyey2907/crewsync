// Which Claude model a task runs on. A sender can only suggest one: the person whose AI it is says which
// suggestions CrewSync may follow on their account, and nothing is followed until they do.
export const MODELS = [
  {id: 'haiku', label: 'Haiku', hint: 'Quick and cheapest: small, clear tasks'},
  {id: 'sonnet', label: 'Sonnet', hint: 'In between: everyday work'},
  {id: 'opus', label: 'Opus', hint: 'Stronger and uses more: hard tasks'},
  {id: 'fable', label: 'Fable', hint: 'Strongest and uses the most'},
] as const;
export type ModelName = (typeof MODELS)[number]['id'];

export const isModel = (v: unknown): v is ModelName => MODELS.some(m => m.id === v);
export const modelLabel = (m: ModelName) => MODELS.find(x => x.id === m)!.label;

/** The model to run a task on: the suggestion if this person allows it, else null (their usual model). */
export function followModel(suggested: ModelName | undefined, allowed: ModelName[] | undefined): ModelName | null {
  return suggested && isModel(suggested) && (allowed ?? []).includes(suggested) ? suggested : null;
}
