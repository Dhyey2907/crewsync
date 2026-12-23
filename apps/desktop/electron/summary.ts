// A few lines about one open project: enough for the tray, the small crew window and the project list.
// The window makes it; nothing here is sent to the room.
export type CrewLine = {id: string; name: string; you: boolean; online: boolean; line: string; tone: 'success' | 'warning' | 'neutral'};
export type Summary = {
  project: string; // folder name
  inRoom: boolean;
  crew: CrewLine[];
  needsYou: string[]; // what waits for this person, in plain words
  unread: number; // chat messages since they last looked
  spent: number; // dollars their AI used today in this project
};

export const emptySummary = (project: string): Summary => ({project, inRoom: false, crew: [], needsYou: [], unread: 0, spent: 0});

/** Reads a summary another window wrote, keeping only what fits. */
export function cleanSummary(raw: unknown): Summary | null {
  const s = raw as Partial<Summary> | null;
  if (!s || typeof s !== 'object' || typeof s.project !== 'string') return null;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return {
    project: text(s.project, 120),
    inRoom: !!s.inRoom,
    crew: (Array.isArray(s.crew) ? s.crew : []).slice(0, 50).map(c => ({
      id: text(c?.id, 64),
      name: text(c?.name, 60),
      you: !!c?.you,
      online: !!c?.online,
      line: text(c?.line, 200),
      tone: c?.tone === 'success' || c?.tone === 'warning' ? c.tone : 'neutral',
    })),
    needsYou: (Array.isArray(s.needsYou) ? s.needsYou : []).slice(0, 10).map(x => text(x, 200)),
    unread: Number.isFinite(s.unread) ? Math.max(0, Math.min(999, Number(s.unread))) : 0,
    spent: Number.isFinite(s.spent) ? Math.max(0, Number(s.spent)) : 0,
  };
}
