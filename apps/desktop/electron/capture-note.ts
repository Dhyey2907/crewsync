// A quick capture on its way from one CrewSync window of this person to another.
export type Capture = {to: 'chat' | 'board'; text: string; picture: string | null};
export const CAPTURE_TEXT = 1900;

/** What another window of this person handed over. */
export function readCapture(raw: unknown): Capture | null {
  const c = raw as Partial<Capture> | null;
  if (!c || (c.to !== 'chat' && c.to !== 'board') || typeof c.text !== 'string' || c.text.length > CAPTURE_TEXT) return null;
  if (!(c.picture === null || (typeof c.picture === 'string' && /^[0-9a-f-]{36}$/.test(c.picture)))) return null;
  return c.text.trim() || c.picture ? {to: c.to, text: c.text, picture: c.picture} : null;
}
