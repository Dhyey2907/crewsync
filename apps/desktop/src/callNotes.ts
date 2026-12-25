// Who agreed to notes in a call, and the lines. Notes run only while everyone in the call wants them; anyone stops
// them for all. Each laptop writes down its own voice and tells the others in the call, straight from laptop to laptop.
export type NotesMessage = {t: 'notes'; wants: boolean} | {t: 'line'; text: string};
export type Line = {who: string | null; text: string; at: number}; // null: me
export type NotesView = {wants: boolean; askedBy: string[]; waitingFor: string[]; isRunning: boolean; stoppedBy: string | null; lines: Line[]; id: string | null};
/** After I left the call, my own last sentences may still be on their way out of the speech engine. A stop is a stop at once. */
const LATE = 60_000;

export function parseNotes(raw: string): NotesMessage | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m?.t === 'notes' && typeof m.wants === 'boolean') return {t: 'notes', wants: m.wants};
    // eslint-disable-next-line no-control-regex
    const text = m?.t === 'line' && typeof m.text === 'string' ? m.text.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 1000) : '';
    return text ? {t: 'line', text} : null;
  } catch {
    return null;
  }
}

/** The time on this laptop's own clock, as a file name: 2026-12-25-03-23-46. */
export function localId(ms: number): string {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join('-');
}

export class CallNotes {
  view: NotesView = {wants: false, askedBy: [], waitingFor: [], isRunning: false, stoppedBy: null, lines: [], id: null};
  private others: string[] = [];
  private agreed = new Set<string>();
  private leftAt = 0;
  constructor(
    private send: (m: NotesMessage, to?: string) => void,
    private changed: (v: NotesView) => void,
    private now: () => number = Date.now,
  ) {}

  private set(v: Partial<NotesView> = {}) {
    const next = {...this.view, ...v};
    next.askedBy = this.others.filter(o => this.agreed.has(o));
    next.waitingFor = next.wants ? this.others.filter(o => !this.agreed.has(o)) : [];
    next.isRunning = next.wants && this.others.length > 0 && !next.waitingFor.length;
    if (next.isRunning && !this.view.isRunning && !next.id) Object.assign(next, {id: localId(this.now()), lines: []});
    this.view = next;
    this.changed(next);
  }
  /** Everyone else in the call. Someone new has not agreed yet, so the notes wait for them. */
  people(ids: string[]) {
    this.others = ids;
    for (const id of this.agreed) if (!ids.includes(id)) this.agreed.delete(id);
    this.set();
  }
  want() {
    this.leftAt = 0;
    // Notes of an earlier round are saved: these are new ones.
    this.set({wants: true, stoppedBy: null, ...(this.view.wants ? {} : {id: null})});
    this.send({t: 'notes', wants: true});
  }
  stop() {
    this.leftAt = 0;
    this.agreed.clear();
    this.set({wants: false, stoppedBy: null});
    this.send({t: 'notes', wants: false});
  }
  /** A laptop can be reached (again): it hears what I want. */
  reached(id: string) {
    if (this.view.wants) this.send({t: 'notes', wants: true}, id);
  }
  got(from: string, raw: string) {
    const m = parseNotes(raw);
    if (!m || !this.others.includes(from)) return;
    if (m.t === 'line') {
      if (this.isOpen()) this.set({lines: [...this.view.lines, {who: from, text: m.text, at: this.now()}]});
      return;
    }
    if (m.wants) {
      this.agreed.add(from);
      return this.set();
    }
    const mattered = this.view.wants || this.agreed.size > 0;
    this.agreed.clear();
    this.set({wants: false, ...(mattered ? {stoppedBy: from} : {})});
  }
  private isOpen = () => this.view.isRunning || (!!this.view.id && this.now() - this.leftAt < LATE);
  /** Something I said, once it is in words. */
  heard(text: string) {
    const m = parseNotes(JSON.stringify({t: 'line', text}));
    if (m?.t !== 'line' || !this.isOpen()) return;
    this.set({lines: [...this.view.lines, {who: null, text: m.text, at: this.now()}]});
    this.send(m);
  }
  /** I left the call: what is there stays with me. */
  left() {
    if (this.view.isRunning) this.leftAt = this.now();
    this.others = [];
    this.agreed.clear();
    this.set({wants: false, stoppedBy: null});
  }
  forget() {
    this.set({lines: [], id: null, stoppedBy: null});
  }
}

export const notesText = (lines: Line[], name: (id: string | null) => string) => lines.map(l => `${name(l.who)}: ${l.text}`).join('\n');

/** What a speech engine makes of coughs and silence is not something anyone said. */
export function cleanSpeech(text: string): string {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return '';
  // Stuck on the same few words.
  const words = t.toLowerCase().split(' ');
  return words.length > 12 && new Set(words).size <= words.length / 6 ? '' : t;
}

/** Cuts what a microphone hears into pieces of speech, at the pauses. 16,000 samples a second. */
export class Pieces {
  private parts: Float32Array[] = [];
  private before: Float32Array | null = null;
  private loud = 0; // samples with speech in them
  private quiet = 0; // samples of silence at the end
  private floor = 0.004;
  constructor(private rate = 16000) {}
  push(part: Float32Array): Float32Array | null {
    let sum = 0;
    for (const x of part) sum += x * x;
    const level = Math.sqrt(sum / part.length);
    const isSpeech = level > Math.max(0.008, this.floor * 3);
    if (!isSpeech) this.floor = this.floor * 0.95 + level * 0.05;
    if (!this.parts.length && !isSpeech) return void (this.before = part), null;
    if (!this.parts.length && this.before) this.parts.push(this.before); // the start of the first word
    this.parts.push(part);
    if (isSpeech) (this.loud += part.length), (this.quiet = 0);
    else this.quiet += part.length;
    const length = this.parts.reduce((n, p) => n + p.length, 0);
    return this.quiet >= this.rate * 0.8 || length >= this.rate * 25 ? this.end() : null;
  }
  /** What is there so far, if somebody said something. */
  end(): Float32Array | null {
    const {parts, loud} = this;
    this.parts = [];
    this.before = null;
    this.loud = this.quiet = 0;
    if (loud < this.rate * 0.4) return null;
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) (all.set(p, at), (at += p.length));
    return all;
  }
}
