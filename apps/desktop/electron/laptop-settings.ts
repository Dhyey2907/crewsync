// Choices about CrewSync on this laptop (looks, tray, recordings, open projects), in one small file in the
// person's CrewSync folder. Every open project window reads the same file, so a change shows up in all of them.
import {existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';

export type LaptopSettings = {
  /** Dark is what CrewSync always was; light, or whatever Windows is set to. */
  mode: 'dark' | 'light' | 'system';
  accent: Accent;
  /** The calm layout with your AI in the middle, or the one CrewSync had before 0.5. */
  layout: 'new' | 'classic';
  /** The box under your AI's terminal for writing to it, to teammates and to their AIs. */
  messageBox: boolean;
  /** What the window's close button does. */
  onClose: 'ask' | 'tray' | 'quit';
  /** The small always-on-top crew window while CrewSync is minimised or in the tray. */
  mini: boolean;
  /** Keep teammates' shared terminals on this laptop, to scroll back through later. */
  record: boolean;
  /** May teammates keep my shared terminal? Ask me each time, always, or never. */
  letReplay: 'ask' | 'yes' | 'no';
  /** Open other projects next to this one instead of restarting in them. */
  severalProjects: boolean;
  /** Open and change project files in CrewSync. */
  editor: boolean;
  /** Show teammates where your cursor is in files you open in the editor. */
  shareCursor: boolean;
  /** Let friends ask to type in your terminal at all (each time still needs your yes). */
  pairRequests: boolean;
  /** Where each project gets its own folder. Null until the person has said where. */
  projectsFolder: string | null;
  /** The editor saves by itself a moment after you stop typing. */
  autosave: boolean;
  /** Keep older versions of project files on this laptop. */
  history: boolean;
  /** Your AI may put prompts it writes for you in the clipboard. */
  copyPrompts: boolean;
  /** Teammates may write to your AI; you are asked the first time for each of them. */
  aiMessages: boolean;
  /** More terminals next to your first one. */
  terminals: boolean;
  /** Skills your AIs share with each other. */
  skills: boolean;
  /** Lend your AI to a friend for a while, or ask to borrow theirs. */
  lending: boolean;
  /** Say so when your AI keeps failing at the same thing. */
  stuckAlarm: boolean;
  /** Voice calls and screen sharing in the room. */
  calls: boolean;
  /** The drawing board. */
  drawing: boolean;
  /** The project map, tour, risk colours and timelapse. */
  explore: boolean;
  /** "Why is this here?" in the editor. */
  why: boolean;
  /** A public link to your running app. Only ever made when you press the button. */
  previewLink: boolean;
  /** Phone and tablet sizes next to each other in the browser. */
  devices: boolean;
  /** Your AI clicks through the app and says what looks broken. */
  lookCheck: boolean;
  /** The shared image shelf. */
  shelf: boolean;
  /** Practice mode: your AI works on a copy until you accept. */
  practice: boolean;
  /** Answer your AI's permission questions from your own phone. Off until you turn it on. */
  phoneApprove: boolean;
};

export const ACCENTS = ['violet', 'blue', 'green', 'rose', 'amber'] as const;
export type Accent = (typeof ACCENTS)[number];

export const DEFAULTS: LaptopSettings = {
  mode: 'dark',
  accent: 'violet',
  layout: process.env.CREWSYNC_LAYOUT === 'classic' ? 'classic' : 'new', // the checks run both layouts
  messageBox: true,
  onClose: 'ask',
  mini: true,
  record: false,
  letReplay: 'ask',
  severalProjects: true,
  editor: true,
  shareCursor: false,
  pairRequests: false,
  projectsFolder: null,
  autosave: true,
  history: true,
  copyPrompts: true,
  aiMessages: true,
  terminals: true,
  skills: true,
  lending: true,
  stuckAlarm: true,
  calls: true,
  drawing: true,
  explore: true,
  why: true,
  previewLink: true,
  devices: true,
  lookCheck: true,
  shelf: true,
  practice: true,
  phoneApprove: false,
};

const ALLOWED: {[K in keyof LaptopSettings]: (v: unknown) => boolean} = {
  mode: v => v === 'dark' || v === 'light' || v === 'system',
  accent: v => (ACCENTS as readonly unknown[]).includes(v),
  layout: v => v === 'new' || v === 'classic',
  messageBox: v => typeof v === 'boolean',
  onClose: v => v === 'ask' || v === 'tray' || v === 'quit',
  mini: v => typeof v === 'boolean',
  record: v => typeof v === 'boolean',
  letReplay: v => v === 'ask' || v === 'yes' || v === 'no',
  severalProjects: v => typeof v === 'boolean',
  editor: v => typeof v === 'boolean',
  shareCursor: v => typeof v === 'boolean',
  pairRequests: v => typeof v === 'boolean',
  projectsFolder: v => v === null || (typeof v === 'string' && isAbsolute(v)),
  autosave: v => typeof v === 'boolean',
  skills: v => typeof v === 'boolean',
  lending: v => typeof v === 'boolean',
  stuckAlarm: v => typeof v === 'boolean',
  calls: v => typeof v === 'boolean',
  drawing: v => typeof v === 'boolean',
  explore: v => typeof v === 'boolean',
  why: v => typeof v === 'boolean',
  previewLink: v => typeof v === 'boolean',
  devices: v => typeof v === 'boolean',
  lookCheck: v => typeof v === 'boolean',
  shelf: v => typeof v === 'boolean',
  practice: v => typeof v === 'boolean',
  phoneApprove: v => typeof v === 'boolean',
  history: v => typeof v === 'boolean',
  copyPrompts: v => typeof v === 'boolean',
  aiMessages: v => typeof v === 'boolean',
  terminals: v => typeof v === 'boolean',
};

/** Keeps only settings this version knows, with values it understands. */
export function cleanSettings(raw: unknown): Partial<LaptopSettings> {
  const out: Record<string, unknown> = {};
  if (raw && typeof raw === 'object') {
    for (const [k, ok] of Object.entries(ALLOWED)) {
      const v = (raw as Record<string, unknown>)[k];
      if (v !== undefined && ok(v)) out[k] = v;
    }
  }
  return out as Partial<LaptopSettings>;
}

export class LaptopSettingsFile {
  private file: string;
  private last: string;
  private listeners = new Set<(s: LaptopSettings) => void>();

  constructor(private home: string) {
    this.file = join(home, 'laptop-settings.json');
    this.last = JSON.stringify(this.get());
  }

  get(): LaptopSettings {
    try {
      return {...DEFAULTS, ...cleanSettings(existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {})};
    } catch {
      return {...DEFAULTS};
    }
  }

  set(change: unknown): LaptopSettings {
    const next = {...this.get(), ...cleanSettings(change)};
    mkdirSync(this.home, {recursive: true});
    // Written next to it and moved into place, so another window never reads half a file.
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, this.file);
    this.check();
    return next;
  }

  onChange(l: (s: LaptopSettings) => void) {
    this.listeners.add(l);
  }

  /** Notice changes made in another CrewSync window. */
  watch() {
    mkdirSync(this.home, {recursive: true});
    const w = watch(this.home, (_e, name) => {
      if (!name || name.toString() === 'laptop-settings.json') this.check();
    });
    w.on('error', () => w.close());
    return w;
  }

  private check() {
    const now = this.get();
    const text = JSON.stringify(now);
    if (text === this.last) return;
    this.last = text;
    for (const l of this.listeners) l(now);
  }
}
