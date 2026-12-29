// The part of the bridge for looks, tray, replay, several projects, the editor and pair mode.
import {ipcRenderer} from 'electron';
import type {CursorMessage} from '@crewsync/shared';
import type {Draft, Opened, Saved} from './editor';
import type {LaptopSettings} from './laptop-settings';
import type {PairView} from './pair';
import type {Version} from './history';
import type {ShelfImage} from '@crewsync/shared';
import type {LinkView} from './public-link';
import type {LookPage} from './look-prompt';
import type {ScreenSource} from './calls';
import type {CallSummary} from './speech';
import type {ProjectMap, Step, Why} from './explore';
import type {Limits, Watch} from './left-notes';
import type {FileHit, Unused} from './find';
import type {Captured, CaptureState} from './capture';
import type {Capture} from './capture-note';
import type {CrowdReport} from './many-visitors';
import type {VisitReport, VisitStep} from './pretend-visitor';
import type {SettingsFound} from './settings-copy';
import type {EnvExample} from './env-example';
import type {TidyOptions} from './tidy-options';
import type {LinkPreview} from './link-preview';
import type {LinkReport} from './link-check';
import type {Frame, Speed, Styles, TextChange} from './browser';
import type {Template} from './templates';
import type {TextFound} from './source-edit';
import type {AppError} from './left-notes';
import type {PracticeView} from './practice';
import type {Answer, HistoryView, OldVersion, ProjectsPage} from './project-ipc';
import type {ProjectsView} from './projects';
import type {Recording, Replay} from './replay';
import type {ReplayView, RoomNow} from './replay-talk';
import type {Summary} from './summary';
import type {TrayProject} from './tray';

export const listen = <A extends unknown[]>(channel: string) => (cb: (...args: A) => void) => {
  const h = (_: unknown, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.off(channel, h);
  };
};

// A project opened for the first time next to another starts with the same small choices.
const first = ipcRenderer.sendSync('crewsync:first-choices') as Record<string, string> | null;
for (const [k, v] of Object.entries(first ?? {})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);

export const crewApi = {
  links: {
    preview: (url: string): Promise<LinkPreview | null> => ipcRenderer.invoke('crewsync:link-preview', url),
    open: (url: string): Promise<void> => ipcRenderer.invoke('crewsync:link-open', url),
  },
  care: {
    isAwake: (): Promise<boolean> => ipcRenderer.invoke('crewsync:is-awake'),
    onAwake: listen<[boolean]>('crewsync:awake'),
    whatsNew: (): Promise<string | null> => ipcRenderer.invoke('crewsync:whats-new'),
    problem: (text: string): void => ipcRenderer.send('crewsync:problem', text),
    report: (): Promise<string> => ipcRenderer.invoke('crewsync:problem-report'),
    reportPage: (): Promise<void> => ipcRenderer.invoke('crewsync:problem-page'),
    saveSettings: (prefs: Record<string, string>): Promise<{ok: boolean; error?: string; file?: string}> => ipcRenderer.invoke('crewsync:settings-save', prefs),
    openSettings: (): Promise<SettingsFound | {ok: false; error?: string}> => ipcRenderer.invoke('crewsync:settings-open'),
  },
  /** Whether the text holds a value from this project's .env file. Answers at once, so a box can say so while you type. */
  isProjectSecret: (text: string): boolean => ipcRenderer.sendSync('crewsync:is-project-secret', text) === true,
  /** The same text with those values starred out. */
  coverProjectSecrets: (text: string): string => String(ipcRenderer.sendSync('crewsync:cover-project-secrets', text)),
  clearer: (text: string): Promise<{ok: boolean; text?: string; error?: string}> => ipcRenderer.invoke('crewsync:clearer', text),
  docs: {
    env: (): Promise<EnvExample | null> => ipcRenderer.invoke('crewsync:env-example'),
    saveEnv: (): Promise<{ok: boolean; error?: string}> => ipcRenderer.invoke('crewsync:env-example-save'),
    readme: (): Promise<{ok: boolean; error?: string; text?: string; file?: string; isNew?: boolean}> => ipcRenderer.invoke('crewsync:readme-draft'),
    saveReadme: (text: string): Promise<{ok: boolean; error?: string}> => ipcRenderer.invoke('crewsync:readme-save', text),
  },
  tidyOptions: (path: string): Promise<TidyOptions> => ipcRenderer.invoke('crewsync:tidy-options', path),
  saveRoomFile: (html: string): Promise<{ok: boolean; error?: string; file?: string}> => ipcRenderer.invoke('crewsync:save-page', html, 'room'),
  projects: {
    view: (): Promise<ProjectsView> => ipcRenderer.invoke('crewsync:projects'),
    onChanged: listen<[ProjectsView]>('crewsync:projects-changed'),
    /** Bring an open project forward, or open one next to this one. No folder: the person picks one. */
    open: (dir?: string): Promise<{ok: boolean}> => ipcRenderer.invoke('crewsync:switch-project', dir ?? null),
    page: (): Promise<ProjectsPage> => ipcRenderer.invoke('crewsync:projects-page'),
    /** Opens the folder all projects are in, or the open project's own, in Explorer or Finder. */
    showFolder: (which: 'projects' | 'project'): Promise<Answer> => ipcRenderer.invoke('crewsync:folder-show', which),
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('crewsync:projects-folder-pick'),
    setFolder: (dir: string): Promise<Answer> => ipcRenderer.invoke('crewsync:projects-folder-set', dir),
    /** A new folder with this name, opened. With an invite it is in that room from the start. */
    make: (name: string, invite?: {relay: string; code: string}, template?: string): Promise<Answer> => ipcRenderer.invoke('crewsync:project-new', name, invite, template),
  },
  /** The room's image shelf: fetches what is missing and says which images are here. */
  shelf: {sync: (items: ShelfImage[], people: string[]): Promise<Record<string, {src: string; path: string}>> => ipcRenderer.invoke('crewsync:shelf-sync', items, people)},
  /** The picture of the drawing board this laptop's AI can look at; null when the board is empty. */
  drawing: {keep: (png: Uint8Array | null): Promise<void> => ipcRenderer.invoke('crewsync:drawing-keep', png)},
  /** A public address for the running app, only after a click. */
  publicLink: {
    get: (): Promise<LinkView> => ipcRenderer.invoke('crewsync:public-link-get'),
    start: (url: string): Promise<Answer> => ipcRenderer.invoke('crewsync:public-link-start', url),
    stop: (): Promise<void> => ipcRenderer.invoke('crewsync:public-link-stop'),
    onChange: (cb: (v: LinkView) => void) => {
      const h = (_: unknown, v: LinkView) => cb(v);
      ipcRenderer.on('crewsync:public-link', h);
      return () => void ipcRenderer.off('crewsync:public-link', h);
    },
  },
  lookCheck: {
    run: (url: string): Promise<{ok: true; pages: LookPage[]; prompt: string} | {ok: false; error: string}> => ipcRenderer.invoke('crewsync:look-check', url),
    stop: (): Promise<void> => ipcRenderer.invoke('crewsync:look-check-stop'),
  },
  /** How close my AI's plan limits are, and what my AI asked to wait for. */
  limits: {
    get: (): Promise<Limits | null> => ipcRenderer.invoke('crewsync:limits'),
    onChanged: listen<[Limits | null]>('crewsync:limits-changed'),
    onWatch: listen<[Watch[]]>('crewsync:watch-asked'),
  },
  /** Which window to show in a call. */
  calls: {
    sources: (): Promise<ScreenSource[]> => ipcRenderer.invoke('crewsync:call-sources'),
    choose: (id: string): Promise<boolean> => ipcRenderer.invoke('crewsync:call-choose', id),
    /** The speech engine for call notes, on this laptop. */
    speechReady: (): Promise<boolean> => ipcRenderer.invoke('crewsync:speech-ready'),
    getSpeech: (): Promise<{ok: boolean; error?: string}> => ipcRenderer.invoke('crewsync:speech-get'),
    speechFiles: (): Promise<Record<string, Uint8Array> | null> => ipcRenderer.invoke('crewsync:speech-files'),
    onSpeechProgress: (cb: (percent: number) => void) => {
      const l = (_e: unknown, p: number) => cb(p);
      ipcRenderer.on('crewsync:speech-progress', l);
      return () => void ipcRenderer.removeListener('crewsync:speech-progress', l);
    },
    keepNotes: (id: string, text: string | null): Promise<string | null> => ipcRenderer.invoke('crewsync:call-notes-keep', id, text),
    summary: (lines: string): Promise<{ok: boolean; summary?: CallSummary; error?: string}> => ipcRenderer.invoke('crewsync:call-summary', lines),
  },
  /** The Explore page and "Why is this here?". Read on this laptop. */
  explore: {
    map: (): Promise<ProjectMap> => ipcRenderer.invoke('crewsync:map'),
    /** Words in the project's own files. Secret files and ignored ones are left out. */
    find: (query: string): Promise<FileHit[]> => ipcRenderer.invoke('crewsync:search-files', query),
    unused: (): Promise<Unused[]> => ipcRenderer.invoke('crewsync:unused'),
    growth: (): Promise<Step[] | null> => ipcRenderer.invoke('crewsync:growth'),
    why: (path: string, line: number, text: string): Promise<Why> => ipcRenderer.invoke('crewsync:why', path, line, text),
    saveVideo: (data: Uint8Array, kind: 'mp4' | 'webm', what?: 'demo'): Promise<Answer & {file?: string}> => ipcRenderer.invoke('crewsync:save-video', data, kind, what),
    savePage: (html: string): Promise<Answer & {file?: string}> => ipcRenderer.invoke('crewsync:save-page', html),
  },
  templates: {
    list: (): Promise<Template[]> => ipcRenderer.invoke('crewsync:templates'),
    save: (name: string): Promise<Answer> => ipcRenderer.invoke('crewsync:template-save', name),
    add: (): Promise<Answer & {name?: string}> => ipcRenderer.invoke('crewsync:template-add'),
    share: (name: string): Promise<Answer & {file?: string}> => ipcRenderer.invoke('crewsync:template-share', name),
    remove: (name: string): Promise<Answer> => ipcRenderer.invoke('crewsync:template-remove', name),
  },
  lowPower: {get: (): Promise<boolean> => ipcRenderer.invoke('crewsync:low-power'), onChange: listen<[boolean]>('crewsync:low-power-changed')},
  /** Quick capture: the small window, and what arrives from it. */
  capture: {
    projects: (): Promise<Array<{key: string; name: string}>> => ipcRenderer.invoke('crewsync:capture-projects'),
    state: (): Promise<CaptureState> => ipcRenderer.invoke('crewsync:capture-state'),
    onState: listen<[]>('crewsync:capture-state-changed'),
    open: () => ipcRenderer.send('crewsync:capture-open'),
    close: () => ipcRenderer.send('crewsync:capture-close'),
    height: (h: number) => ipcRenderer.send('crewsync:capture-height', h),
    screen: (): Promise<string | null> => ipcRenderer.invoke('crewsync:capture-screen'),
    send: (key: string, c: Capture): Promise<Answer> => ipcRenderer.invoke('crewsync:capture-send', key, c),
    onCaptured: listen<[Captured]>('crewsync:captured'),
  },
  /** Tools for my own running app: links, slow internet, changing words and colours. */
  appTools: {
    frame: (): Promise<Frame | null> => ipcRenderer.invoke('crewsync:browser-frame'),
    picture: (): Promise<string | null> => ipcRenderer.invoke('crewsync:browser-picture'),
    checkLinks: (url: string): Promise<LinkReport> => ipcRenderer.invoke('crewsync:link-check', url),
    stopLinks: (): Promise<void> => ipcRenderer.invoke('crewsync:link-check-stop'),
    manyVisitors: (url: string, count: number): Promise<CrowdReport> => ipcRenderer.invoke('crewsync:many-visitors', url, count),
    stopVisitors: (): Promise<void> => ipcRenderer.invoke('crewsync:many-visitors-stop'),
    pretendVisitor: (url: string, goal: string): Promise<VisitReport> => ipcRenderer.invoke('crewsync:pretend-visitor', url, goal),
    stopPretending: (): Promise<void> => ipcRenderer.invoke('crewsync:pretend-visitor-stop'),
    onPretendStep: listen<[VisitStep]>('crewsync:pretend-step'),
    speed: (s: Speed) => ipcRenderer.send('crewsync:browser-speed', s),
    edit: (on: boolean) => ipcRenderer.send('crewsync:browser-edit', on),
    onText: listen<[TextChange]>('crewsync:browser-text'),
    findText: (old: string): Promise<TextFound> => ipcRenderer.invoke('crewsync:text-find', old),
    changeText: (old: string, next: string): Promise<Answer & {path?: string}> => ipcRenderer.invoke('crewsync:text-change', old, next),
    styles: (): Promise<Styles | null> => ipcRenderer.invoke('crewsync:browser-styles'),
    tune: (t: object | null) => ipcRenderer.send('crewsync:browser-tune', t),
    /** Which files have these colours; with `really`, they are changed. */
    colours: (change: Record<string, string>, really: boolean): Promise<{paths: string[]; missing: string[]}> => ipcRenderer.invoke('crewsync:colours-change', change, really),
  },
  /** Errors my own running app reports in the browser tab. */
  appErrors: {
    get: (): Promise<AppError[]> => ipcRenderer.invoke('crewsync:app-errors'),
    clear: (): Promise<void> => ipcRenderer.invoke('crewsync:app-errors-clear'),
    onChange: listen<[AppError[]]>('crewsync:app-errors-changed'),
  },
  /** Practice mode: the AI works on a copy of the project. */
  practice: {
    view: (): Promise<PracticeView> => ipcRenderer.invoke('crewsync:practice'),
    start: (): Promise<Answer> => ipcRenderer.invoke('crewsync:practice-start'),
    startAi: (id: string, folder: string): Promise<Answer> => ipcRenderer.invoke('crewsync:practice-ai', id, folder),
    patch: (path: string): Promise<string | null> => ipcRenderer.invoke('crewsync:practice-patch', path),
    accept: (paths: string[]): Promise<Answer & {count?: number}> => ipcRenderer.invoke('crewsync:practice-accept', paths),
    stop: (): Promise<Answer> => ipcRenderer.invoke('crewsync:practice-stop'),
  },
  /** Older versions of files, and copies outside the project. */
  saved: {
    history: (): Promise<HistoryView> => ipcRenderer.invoke('crewsync:history'),
    onChanged: listen<[]>('crewsync:history-changed'),
    versions: (path: string): Promise<Version[]> => ipcRenderer.invoke('crewsync:history-versions', path),
    read: (path: string, hash: string): Promise<OldVersion | null> => ipcRenderer.invoke('crewsync:history-read', path, hash),
    restore: (path: string, hash: string): Promise<Answer> => ipcRenderer.invoke('crewsync:history-restore', path, hash),
    clear: (): Promise<void> => ipcRenderer.invoke('crewsync:history-clear'),
    copy: (path: string): Promise<Answer & {file?: string}> => ipcRenderer.invoke('crewsync:save-copy', path),
    zip: (): Promise<Answer & {file?: string; count?: number}> => ipcRenderer.invoke('crewsync:save-zip'),
  },
  /** The AI writes a summary, the session is emptied, and it carries on from the summary. */
  freshStart: (id: string): Promise<{ok: boolean; error?: string; file?: string}> => ipcRenderer.invoke('crewsync:fresh-start', id),
  /** The summary is written: the clean session starts now. */
  onFreshStep: listen<[string]>('crewsync:fresh-step'),
  onPromptCopied: listen<[string]>('crewsync:prompt-copied'),
  terminalIsIdle: (id: string): Promise<boolean> => ipcRenderer.invoke('crewsync:pty-idle', id),
  laptop: {
    get: (): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-get'),
    set: (change: Partial<LaptopSettings>): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-set', change),
    onChanged: listen<[LaptopSettings]>('crewsync:laptop-settings'),
  },
  /** Who is in the room now, for the parts that live in the main process. */
  crewNow: (room: RoomNow) => ipcRenderer.send('crewsync:crew-now', room),
  editor: {
    open: (path: string): Promise<Opened> => ipcRenderer.invoke('crewsync:editor-open', path),
    changed: (path: string, hash: string): Promise<{text: string; hash: string} | 'gone' | 'other' | null> => ipcRenderer.invoke('crewsync:editor-changed', path, hash),
    save: (path: string, text: string, hash: string, over?: string): Promise<Saved> => ipcRenderer.invoke('crewsync:editor-save', path, text, hash, over),
    keepDraft: (path: string, draft: Draft | null) => ipcRenderer.send('crewsync:editor-draft', path, draft),
    cursor: (m: CursorMessage) => ipcRenderer.send('crewsync:cursor', m),
    onCursor: listen<[string, CursorMessage]>('crewsync:cursor-from'),
  },
  pair: {
    view: (): Promise<PairView> => ipcRenderer.invoke('crewsync:pair-view-get'),
    onView: listen<[PairView]>('crewsync:pair-view'),
    ask: (id: string) => ipcRenderer.send('crewsync:pair-ask', id),
    allow: (number: string, minutes: number): Promise<boolean> => ipcRenderer.invoke('crewsync:pair-allow', number, minutes),
    refuse: () => ipcRenderer.send('crewsync:pair-refuse'),
    type: (data: string) => ipcRenderer.send('crewsync:pair-type', data),
    stop: () => ipcRenderer.send('crewsync:pair-stop'),
    dismiss: () => ipcRenderer.send('crewsync:pair-dismiss'),
  },
  replay: {
    term: (from: string, name: string, data: string | null) => ipcRenderer.send('crewsync:replay-term', from, name, data),
    view: (): Promise<ReplayView> => ipcRenderer.invoke('crewsync:replay-view-get'),
    onView: listen<[ReplayView]>('crewsync:replay-view'),
    decide: (id: string, allow: boolean) => ipcRenderer.send('crewsync:replay-decide', id, allow),
    list: (): Promise<Recording[]> => ipcRenderer.invoke('crewsync:replay-list'),
    read: (id: string): Promise<Replay | null> => ipcRenderer.invoke('crewsync:replay-read', id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('crewsync:replay-remove', id),
    onChanged: listen<[]>('crewsync:replay-changed'),
  },
  tray: {
    /** What this project looks like in a few lines, for the tray and the small crew window. */
    summary: (s: Summary) => ipcRenderer.send('crewsync:summary', s),
    view: (): Promise<TrayProject[]> => ipcRenderer.invoke('crewsync:mini-view'),
    onMini: listen<[TrayProject[]]>('crewsync:mini-changed'),
    open: (key: string) => ipcRenderer.send('crewsync:mini-open', key),
    away: () => ipcRenderer.send('crewsync:mini-away'),
    height: (h: number) => ipcRenderer.send('crewsync:mini-height', h),
    lookingNow: (): Promise<boolean> => ipcRenderer.invoke('crewsync:looking-now'),
    onLooking: listen<[boolean]>('crewsync:looking'),
    onCloseAsked: listen<[]>('crewsync:close-asked'),
    close: (choice: 'tray' | 'quit', remember: boolean): Promise<void> => ipcRenderer.invoke('crewsync:close-choice', choice, remember),
  },
};
