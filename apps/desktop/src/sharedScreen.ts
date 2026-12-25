// What teammates see of my terminal: a copy of the drawn screen with secrets covered.
//
// The shell's own output can't be filtered safely. It prints a line key by key, redraws it in pieces, colours
// halves of words and jumps around, so "password=…" never passes by in one piece. The screen it adds up to
// does have it in one piece. So the lines are read back from the terminal, covered there, and only then sent,
// as plain "put this line there" commands. Nothing of the original output is passed on.
import type {IBuffer, IBufferCell, IMarker, Terminal} from '@xterm/xterm';

import {SECRET_NAME, TERM_BUFFER_LIMIT} from '@crewsync/shared';
const PATTERNS: RegExp[] = [
  // From the first letter on: while it is being typed, half a password is already too much.
  new RegExp(String.raw`(?<=${SECRET_NAME}["'\`]?[ \t]{0,3}(?:=>|:=|[:=])[ \t]{0,3})(?:"[^"\n]*"?|'[^'\n]*'?|\S+)`, 'gi'),
  new RegExp(String.raw`(?<=(?:^|\s)--?[\w-]*${SECRET_NAME}[ \t]{1,3})(?:"[^"\n]*"?|'[^'\n]*'?|[^\s-]\S*)`, 'gi'),
  /(?<=\bBearer )[A-Za-z0-9._~+/=-]+/gi,
  /(?<=:\/\/[^\s/:@]*:)[^\s/@]+(?=@)/g, // https://name:password@host
  /\bsk-[A-Za-z0-9_-]+/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{4,}/g,
  /\bgh[pousr]_[A-Za-z0-9]+/g,
  /\bgithub_pat_\w+/g,
  /\bxox[abposr]-[A-Za-z0-9-]+/g,
  /\bAIza[0-9A-Za-z_-]+/g,
  /\beyJ[A-Za-z0-9_-]{4,}[A-Za-z0-9._-]*/g,
];

/** The stretches of a line to cover. A guard against accidents: it knows how secrets usually look, no more. */
export function secretSpans(line: string): Array<[number, number]> {
  return PATTERNS.flatMap(re => [...line.matchAll(re)].map(m => [m.index, m.index + m[0].length] as [number, number])).filter(([a, b]) => b > a);
}

const KEY_START = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/;
/** A line that can be part of a key block, also with a line number in front. */
const KEY_LINE = /^[\s\d│|:]*[A-Za-z0-9+/=:,\s-]*$/;

/** How far above the screen to read as well, so a key block or long line that starts there is still recognised. */
const LOOK_BACK = 150;

type Cell = {chars: string; width: number; sgr: string; plain: boolean};

function sgrOf(c: IBufferCell): string {
  const s: Array<number | string> = [0];
  if (c.isBold()) s.push(1);
  if (c.isDim()) s.push(2);
  if (c.isItalic()) s.push(3);
  if (c.isUnderline()) s.push(4);
  if (c.isInverse()) s.push(7);
  if (c.isInvisible()) s.push(8);
  if (c.isStrikethrough()) s.push(9);
  const color = (base: number, isRgb: boolean, isPalette: boolean, v: number) => {
    if (isRgb) s.push(`${base};2;${(v >> 16) & 255};${(v >> 8) & 255};${v & 255}`);
    else if (isPalette) s.push(`${base};5;${v}`);
  };
  color(38, c.isFgRGB(), c.isFgPalette(), c.getFgColor());
  color(48, c.isBgRGB(), c.isBgPalette(), c.getBgColor());
  return `\x1b[${s.join(';')}m`;
}

/** Lines from..to (exclusive) of the buffer as text to print, with the secrets covered. */
export function coveredLines(term: Terminal, buf: IBuffer, from: number, to: number): string[] {
  const start = Math.max(0, from - LOOK_BACK);
  const rows: Cell[][] = [];
  const wraps: boolean[] = [];
  let probe: IBufferCell | undefined;
  for (let y = start; y < to; y++) {
    const line = buf.getLine(y);
    const cells: Cell[] = [];
    for (let x = 0; line && x < Math.min(term.cols, line.length); x++) {
      probe = line.getCell(x, probe);
      if (!probe) break;
      const width = probe.getWidth();
      if (!width) continue; // the second half of a wide character
      cells.push({chars: probe.getChars() || ' ', width, sgr: sgrOf(probe), plain: !probe.getChars() && !!probe.isBgDefault() && !probe.isInverse()});
    }
    rows.push(cells);
    wraps.push(!!line?.isWrapped);
  }

  let inKey = false;
  for (let i = 0; i < rows.length; ) {
    // One line as the person sees it: rows that run on into the next one belong together.
    let end = i + 1;
    const full = (r: Cell[]) => r.length > 0 && r.at(-1)!.chars !== ' ';
    while (end < rows.length && (wraps[end] || full(rows[end - 1]))) end++;
    const cells = rows.slice(i, end).flat();
    i = end;
    let text = '';
    const owner: Cell[] = [];
    for (const c of cells) {
      for (let k = 0; k < c.chars.length; k++) owner.push(c);
      text += c.chars;
    }
    const spans = secretSpans(text);
    const begins = KEY_START.exec(text);
    if (inKey || begins) {
      const ends = KEY_END.exec(text);
      if (begins || ends || KEY_LINE.test(text)) spans.push([begins && !inKey ? begins.index : 0, ends ? ends.index + ends[0].length : text.length]);
      inKey = !ends && (!!begins || KEY_LINE.test(text));
    }
    for (const [a, b] of spans) for (const c of owner.slice(a, b)) if (c.chars !== ' ') c.chars = '*'.repeat(c.width);
  }

  return rows.slice(from - start).map(cells => {
    let last = cells.length;
    while (last && cells[last - 1].plain) last--;
    let sgr = '';
    let out = '';
    for (const c of cells.slice(0, last)) {
      if (c.sgr !== sgr) out += sgr = c.sgr;
      out += c.chars;
    }
    return `${out}\x1b[0m`;
  });
}

type Sent = {top: number; lines: Map<number, string>};

/** Follows one terminal and says what to send so that teammates see the same, covered. */
export class SharedScreen {
  private size = '';
  private normal: Sent = {top: 0, lines: new Map()};
  private alternate: Sent = {top: 0, lines: new Map()};
  private wasAlternate = false;
  /** Lines get numbers that stay the same while the scrollback drops old ones. The mark ties number to line. */
  private mark: {marker: IMarker; line: number} | null = null;
  /** Everything above this was there before sharing began, and stays private. */
  private begin: IMarker | null = null;
  /** The lines that were on the screen then, one mark each: a line stays private until something new is written on it. */
  private earlier: IMarker[] = [];

  constructor(
    readonly term: Terminal,
    private limit: number,
    /** Sharing begins now: what is on the screen already isn't sent, only what changes from here on. */
    hideWhatIsThere: boolean,
  ) {
    if (!hideWhatIsThere) return;
    const buf = term.buffer.active;
    const top = buf.baseY;
    coveredLines(term, buf, top, top + term.rows).forEach((l, i) => this.of(buf).lines.set(top + i, l));
    this.normal.top = term.buffer.normal.baseY;
    this.size = this.sizeNow();
    this.isHiding = this.wasAlternate = buf.type === 'alternate';
    if (buf.type === 'normal') this.keepPrivate(buf);
    else this.isShellHidden = true;
  }

  /** What is on the screen now was there before sharing began. */
  private keepPrivate(buf: IBuffer) {
    const {term} = this;
    const top = buf.baseY;
    this.begin = term.registerMarker(1) ?? null;
    for (let row = 0; row < term.rows; row++) {
      if (!buf.getLine(top + row)?.translateToString(true)) continue;
      const m = term.registerMarker(row - buf.cursorY);
      if (m) this.earlier.push(m);
    }
    this.setMark(0);
  }
  /** Sharing began in a full-screen program: the shell behind it comes back when that closes. */
  private isShellHidden = false;

  private of(buf: IBuffer) {
    return buf.type === 'alternate' ? this.alternate : this.normal;
  }
  private sizeNow() {
    return `${this.term.rows};${this.term.cols}`;
  }
  private setMark(offset: number) {
    const buf = this.term.buffer.normal;
    this.mark?.marker.dispose();
    const marker = this.term.registerMarker(0);
    this.mark = marker ? {marker, line: buf.baseY + buf.cursorY + offset} : null;
  }

  /**
   * The messages that bring teammates up to date. Now and then the whole screen goes along: the room keeps only
   * the last part, and someone who comes in later would otherwise see holes where nothing changed for a while.
   */
  update(): string[] {
    const out = this.changes();
    for (const d of out) this.since += d.length;
    // On a full-screen program that was already open when sharing began, that would show what stays private.
    if (this.since < Math.max(8000, TERM_BUFFER_LIMIT - 4000 - this.whole) || this.isHiding) return out;
    this.redraw = true;
    const all = this.changes();
    this.redraw = false;
    this.whole = this.since = all.reduce((n, d) => n + d.length, 0);
    return [...out, ...all];
  }
  private since = 0;
  private whole = 0;
  private redraw = false;
  private isHiding = false;

  private changes(): string[] {
    const {term} = this;
    const buf = term.buffer.active;
    const isAlternate = buf.type === 'alternate';
    const sent = this.of(buf);
    const resized = this.size !== this.sizeNow();
    this.size = this.sizeNow();
    if (!isAlternate) this.isHiding = false;
    if (!isAlternate && this.isShellHidden) {
      this.isShellHidden = false;
      const top = buf.baseY;
      coveredLines(term, buf, top, top + term.rows).forEach((l, i) => sent.lines.set(top + i, l));
      sent.top = top;
      this.keepPrivate(buf);
    }
    if (isAlternate && !this.wasAlternate) sent.lines.clear();
    this.wasAlternate = isAlternate;

    // number = line + offset
    let offset = 0;
    if (!isAlternate && this.mark) offset = this.mark.marker.line >= 0 ? this.mark.line - this.mark.marker.line : sent.top + term.rows; // all known lines are gone
    const top = buf.baseY + offset;
    // After a resize the old numbers mean nothing: draw the screen again as it is now.
    const isNew = resized || this.redraw || top < sent.top;
    if (isNew) {
      sent.lines.clear();
      sent.top = top;
    }
    const isAbove = (n: number) => !isAlternate && !!this.begin && this.begin.line >= 0 && n - offset < this.begin.line;
    this.earlier = this.earlier.filter(m => m.line >= 0);
    const old = new Set(isAlternate ? [] : this.earlier.map(m => m.line));
    // A narrower window breaks one line into several: they belong together.
    const isPrivate = (n: number) => {
      if (isAbove(n)) return true;
      if (isAlternate || !old.size) return false;
      let line = n - offset;
      while (line > 0 && !old.has(line) && buf.getLine(line)?.isWrapped) line--;
      return old.has(line);
    };
    const written = new Set<number>();

    const m = term.modes;
    const head = `\x1b[8;${this.size}t\x1b[?1049${isAlternate ? 'h' : 'l'}\x1b[?1${m.applicationCursorKeysMode ? 'h' : 'l'}\x1b[?2004${m.bracketedPasteMode ? 'h' : 'l'}`;
    const tail = `\x1b[${buf.cursorY + 1};${Math.min(buf.cursorX + 1, term.cols)}H`;
    const steps: string[] = [];
    const firstLine = Math.max(sent.top - offset, 0);
    const lines = coveredLines(term, buf, firstLine, buf.baseY + term.rows);
    let highest: number | null = null;
    lines.forEach((text, i) => {
      const n = firstLine + offset + i;
      if (isNew && isPrivate(n)) {
        sent.lines.set(n, text);
        steps.push(`\x1b[${n - sent.top + 1};1H\x1b[0m\x1b[K`);
        return;
      }
      const row = n - sent.top + 1;
      const isBelow = row > term.rows; // one more line than fitted: move everything up
      const known = sent.lines.get(n);
      if (!isBelow && known === text) return;
      // An empty line on an empty screen needs no telling.
      if (!isBelow && known === undefined && !isNew && text === '\x1b[0m') return void sent.lines.set(n, text);
      if (isAbove(n)) highest ??= n;
      written.add(n - offset);
      sent.lines.set(n, text);
      let step = `${isBelow ? `\x1b[${term.rows};1H\x1b[0m\n` : `\x1b[${row};1H`}\x1b[0m\x1b[K${text}`;
      // Absurdly many colours in one line: better without them than cut in half.
      if (head.length + step.length + tail.length > this.limit) step = step.replace(/\x1b\[[\d;]*m/g, '').slice(0, this.limit - head.length - tail.length);
      steps.push(step);
      if (text !== '\x1b[0m') this.shown = true;
    });
    sent.top = top;
    for (const n of sent.lines.keys()) if (n < top) sent.lines.delete(n);
    if (!isAlternate) {
      this.earlier = this.earlier.filter(m => !written.has(m.line) || void m.dispose());
      if (highest !== null) {
        // The program wrote above the old mark (a cleared screen): from there on it is shared.
        this.begin?.dispose();
        this.begin = term.registerMarker(highest - offset - (buf.baseY + buf.cursorY)) ?? null;
      }
      this.setMark(offset);
    }

    if (!this.shown) return []; // only a cursor on an empty screen: no reason to open an empty terminal for everyone
    const out: string[] = [];
    let body = '';
    for (const s of steps) {
      if (body && head.length + body.length + s.length + tail.length > this.limit) {
        out.push(head + body + tail);
        body = '';
      }
      body += s;
    }
    const where = head + tail;
    if (body || where !== this.where) out.push(head + body + tail);
    this.where = where;
    return out;
  }
  private where = '';
  private shown = false;
}

/** Did this come from SharedScreen, so already covered? (Older versions send the shell's own output.) */
export const isCovered = (data: string) => /^\x1b\[8;\d+;\d+t/.test(data);
