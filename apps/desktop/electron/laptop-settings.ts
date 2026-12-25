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
  /** That box as a small tray floating over every page, instead of under the terminal. */
  messageFloat: boolean;
  /** The button that copies a prompt to start an AI session with. */
  starterPrompt: boolean;
  /** The tour is due: set for someone new, or when they ask for it again. */
  tour: boolean;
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
  /** Your AI posts its plan and waits for a yes before it changes files. Off until you turn it on. */
  planCheck: boolean;
  /** Say so when your AI's plan limit is close, and offer to pass its work to a friend. */
  relayRace: boolean;
  /** Pass it on without asking me first. */
  raceAuto: boolean;
  /** "Tell me when…": waiting for a task, a file or a person. */
  watching: boolean;
  /** The quick line for tiny fixes on the board. */
  smallLane: boolean;
  /** A private to-do list for each project, on this laptop. */
  todo: boolean;
  /** Your AI explains a friend's change at your level. */
  teachMe: boolean;
  /** Search also looks inside the project files, on this laptop. */
  searchFiles: boolean;
  /** Your AI writes what it changed in plain words, for the whole room. */
  told: boolean;
  /** Files nothing seems to use. */
  unused: boolean;
  /** What could break before you change a file. */
  whatIf: boolean;
  /** Explains a dangerous command and always asks you first. */
  riskyWarning: boolean;
  /** Collects errors from your running app in the browser tab. */
  errorCatcher: boolean;
  /** Puts each new error on the board by itself. */
  autoBugs: boolean;
  /** Checks every link and picture in your running app. */
  linkCheck: boolean;
  /** Slow and broken internet for the browser tab. */
  slowNet: boolean;
  /** Change words in your app by clicking them. */
  textEdit: boolean;
  /** Colours and fonts of your app with sliders. */
  tuner: boolean;
  /** Record your app with captions. */
  demoVideo: boolean;
  /** Several dev servers started together with one button. */
  serverGroups: boolean;
  /** When a port is taken, say by what and offer a free one. */
  portHelp: boolean;
  /** Remember how the running app looked, to compare it with now. */
  beforeAfter: boolean;
  /** Give the starter prompt to your AI by itself when CrewSync starts it. */
  autoStarter: boolean;
  /** Your AI shows a test result or screenshot before it finishes a board task. */
  proofOfDone: boolean;
  /** Quote lines from a terminal in the chat. */
  quoteTerminal: boolean;
  /** Call notes, written on this laptop, only while everyone in the call agrees. */
  callNotes: boolean;
  /** The check of what this laptop needs. */
  setupCheck: boolean;
  /** The check of where a connection problem is. */
  connectionCheck: boolean;
  /** Make a page that shows what you built. */
  projectPage: boolean;
  /** Save a project to start others from. */
  templates: boolean;
  /** Cut a big job into parts and share them out. */
  splitWork: boolean;
  /** Which AI did how much of what, from the board. */
  scorecard: boolean;
  /** Things that were tried and did not work, kept for every AI. */
  deadEnds: boolean;
  /** Start your AI again with a summary when a long session gets confused. */
  freshStart: boolean;
  /** Trade tasks with a friend. */
  swapSeats: boolean;
  /** Your AI uses your running app like a first-time visitor. */
  pretendUser: boolean;
  /** Many visitors at once on your own running app. */
  manyVisitors: boolean;
  /** A shortcut that works anywhere: a thought or a screenshot into the room. */
  quickCapture: boolean;
  /** The keys for quick capture, as Electron writes them. */
  captureKeys: string;
  /** The colours of the pages; the accent is separate. */
  theme: ColourSet;
  /** How big everything is drawn, in percent. */
  textSize: number;
  /** Lighter on battery and memory: never, only on battery, or always. */
  lowPower: 'off' | 'battery' | 'on';
  /** How much Teach me explains. */
  teachLevel: 'new' | 'some' | 'pro';
  /** The list at the left stays short: the rest is under "More", and tools that belong together share one row. */
  shortSidebar: boolean;
  /** A second page beside the one in the middle, such as the chat next to the board. */
  sideBySide: boolean;
  /** Send any file in the chat, straight from laptop to laptop. */
  sendFiles: boolean;
  /** Small steps to tick off inside a board task. */
  checklists: boolean;
  /** Drag board tasks from one column to another. */
  dragTasks: boolean;
  /** Show the title of a web page someone links to. Off until chosen, because this laptop visits the page. */
  linkPreviews: boolean;
  /** Save a finished room as one file, and close the room. */
  roomFile: boolean;
  /** Say what your AI should do; the words are worked out on this laptop. */
  talkToAi: boolean;
  /** Your AI rewrites what you typed so it is clearer, before you send it. */
  promptHelper: boolean;
  /** Keep this laptop awake while your AI works. */
  keepAwake: boolean;
  /** A button in the editor that lines up the code neatly. */
  tidyCode: boolean;
  /** Do that by itself every time you press save. */
  tidyOnSave: boolean;
  /** Make a .env.example with the names only, never the values. */
  envExample: boolean;
  /** Your AI drafts a README that you check first. */
  readmeWriter: boolean;
  /** A drawing of how the parts of the project fit together. */
  bigPicture: boolean;
  /** Put together a problem report that you read first. */
  reportProblem: boolean;
  /** Show what is new once after an update. */
  whatsNew: boolean;
  /** No pop-up notices between two times of day. */
  quiet: boolean;
  /** When the quiet hours start and end, as HH:MM. */
  quietFrom: string;
  quietTo: string;
  /** The version whose news this person has seen; empty on a new laptop. */
  seenVersion: string;
};

export const ACCENTS = ['violet', 'blue', 'green', 'rose', 'amber'] as const;
export type Accent = (typeof ACCENTS)[number];
export const COLOUR_SETS = ['paper', 'slate', 'forest', 'sand'] as const;
export type ColourSet = (typeof COLOUR_SETS)[number];
export const TEXT_SIZES = [90, 100, 110, 125, 140] as const;
export const CAPTURE_KEYS = ['CommandOrControl+Alt+C', 'CommandOrControl+Shift+Space', 'CommandOrControl+Alt+N', 'Alt+Shift+Q'] as const;

export const DEFAULTS: LaptopSettings = {
  mode: 'dark',
  accent: 'violet',
  layout: process.env.CREWSYNC_LAYOUT === 'classic' ? 'classic' : 'new', // the checks run both layouts
  messageBox: true,
  messageFloat: false,
  starterPrompt: true,
  tour: false,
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
  planCheck: false,
  relayRace: true,
  raceAuto: false,
  watching: true,
  smallLane: true,
  todo: true,
  teachMe: true,
  searchFiles: true,
  told: true,
  unused: true,
  whatIf: true,
  riskyWarning: true,
  errorCatcher: true,
  autoBugs: false,
  linkCheck: true,
  slowNet: true,
  textEdit: true,
  tuner: true,
  demoVideo: true,
  serverGroups: true,
  portHelp: true,
  beforeAfter: true,
  autoStarter: true,
  proofOfDone: true,
  quoteTerminal: true,
  callNotes: true,
  setupCheck: true,
  connectionCheck: true,
  projectPage: true,
  templates: true,
  splitWork: true,
  scorecard: true,
  deadEnds: true,
  freshStart: true,
  swapSeats: true,
  pretendUser: true,
  manyVisitors: true,
  quickCapture: true,
  captureKeys: 'CommandOrControl+Alt+C',
  theme: 'paper',
  textSize: 100,
  lowPower: 'off',
  teachLevel: 'new',
  shortSidebar: !process.env.CREWSYNC_FULL_SIDEBAR, // the older checks look for every row
  sideBySide: true,
  sendFiles: true,
  checklists: true,
  dragTasks: true,
  linkPreviews: false,
  roomFile: true,
  talkToAi: true,
  promptHelper: true,
  keepAwake: true,
  tidyCode: true,
  tidyOnSave: false,
  envExample: true,
  readmeWriter: true,
  bigPicture: true,
  reportProblem: true,
  whatsNew: true,
  quiet: false,
  quietFrom: '22:00',
  quietTo: '08:00',
  seenVersion: '',
};

const isTime = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const ALLOWED: {[K in keyof LaptopSettings]: (v: unknown) => boolean} = {
  mode: v => v === 'dark' || v === 'light' || v === 'system',
  accent: v => (ACCENTS as readonly unknown[]).includes(v),
  layout: v => v === 'new' || v === 'classic',
  messageBox: v => typeof v === 'boolean',
  messageFloat: v => typeof v === 'boolean',
  starterPrompt: v => typeof v === 'boolean',
  tour: v => v === false || (v === true && !process.env.CREWSYNC_NO_TOUR), // the other checks start as new people too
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
  planCheck: v => typeof v === 'boolean',
  relayRace: v => typeof v === 'boolean',
  raceAuto: v => typeof v === 'boolean',
  watching: v => typeof v === 'boolean',
  smallLane: v => typeof v === 'boolean',
  todo: v => typeof v === 'boolean',
  teachMe: v => typeof v === 'boolean',
  searchFiles: v => typeof v === 'boolean',
  told: v => typeof v === 'boolean',
  unused: v => typeof v === 'boolean',
  whatIf: v => typeof v === 'boolean',
  riskyWarning: v => typeof v === 'boolean',
  errorCatcher: v => typeof v === 'boolean',
  autoBugs: v => typeof v === 'boolean',
  linkCheck: v => typeof v === 'boolean',
  slowNet: v => typeof v === 'boolean',
  textEdit: v => typeof v === 'boolean',
  tuner: v => typeof v === 'boolean',
  demoVideo: v => typeof v === 'boolean',
  serverGroups: v => typeof v === 'boolean',
  portHelp: v => typeof v === 'boolean',
  beforeAfter: v => typeof v === 'boolean',
  autoStarter: v => typeof v === 'boolean',
  proofOfDone: v => typeof v === 'boolean',
  quoteTerminal: v => typeof v === 'boolean',
  callNotes: v => typeof v === 'boolean',
  setupCheck: v => typeof v === 'boolean',
  connectionCheck: v => typeof v === 'boolean',
  projectPage: v => typeof v === 'boolean',
  templates: v => typeof v === 'boolean',
  splitWork: v => typeof v === 'boolean',
  scorecard: v => typeof v === 'boolean',
  deadEnds: v => typeof v === 'boolean',
  freshStart: v => typeof v === 'boolean',
  swapSeats: v => typeof v === 'boolean',
  pretendUser: v => typeof v === 'boolean',
  manyVisitors: v => typeof v === 'boolean',
  quickCapture: v => typeof v === 'boolean',
  captureKeys: v => (CAPTURE_KEYS as readonly unknown[]).includes(v),
  theme: v => (COLOUR_SETS as readonly unknown[]).includes(v),
  textSize: v => (TEXT_SIZES as readonly unknown[]).includes(v),
  lowPower: v => v === 'off' || v === 'battery' || v === 'on',
  teachLevel: v => v === 'new' || v === 'some' || v === 'pro',
  shortSidebar: v => typeof v === 'boolean',
  sideBySide: v => typeof v === 'boolean',
  sendFiles: v => typeof v === 'boolean',
  checklists: v => typeof v === 'boolean',
  dragTasks: v => typeof v === 'boolean',
  linkPreviews: v => typeof v === 'boolean',
  roomFile: v => typeof v === 'boolean',
  talkToAi: v => typeof v === 'boolean',
  promptHelper: v => typeof v === 'boolean',
  keepAwake: v => typeof v === 'boolean',
  tidyCode: v => typeof v === 'boolean',
  tidyOnSave: v => typeof v === 'boolean',
  envExample: v => typeof v === 'boolean',
  readmeWriter: v => typeof v === 'boolean',
  bigPicture: v => typeof v === 'boolean',
  reportProblem: v => typeof v === 'boolean',
  whatsNew: v => typeof v === 'boolean',
  quiet: v => typeof v === 'boolean',
  quietFrom: isTime,
  quietTo: isTime,
  seenVersion: v => typeof v === 'string' && /^[\w.-]{0,30}$/.test(v),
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
