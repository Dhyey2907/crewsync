// Stands in for the part of CrewSync that lives outside its window: files, terminals, git, settings. The type
// is the app's own, so this can't fall behind it unnoticed. Whatever would need a real laptop says so.
import type {CrewsyncApi, CrewsyncConfig} from '../../apps/desktop/electron/preload';
import type {LaptopSettings} from '../../apps/desktop/electron/laptop-settings';
import * as web from './browser';
import {allVersions, APP_URL, changed, committed, DIR, files, hash, patchOf, PORT, uncommitted, versions, write} from './project';
import {act, ANA, BEN, benArrives, newRoom, RELAY, ROOM, roomNumber, state} from './room';
import {PROTOCOL_VERSION} from '@crewsync/shared';
import {data, exited, isServerUp, previewUrl, pty, serverUrl} from './terminal';
import {NOT_HERE, signal, wait} from './wire';

const no = async () => ({ok: false as const, error: NOT_HERE});
const yes = async () => ({ok: true as const});
const nothing = async () => {};
const never = () => signal<never[]>().on as never;
const DAY = 86_400_000;
const began = Date.now();

let room: CrewsyncConfig['room'] = {relay: RELAY, roomId: ROOM, sharing: true, files: true, aiStatus: true, autoWork: false};
let name = 'Ana';
const config = (): CrewsyncConfig => ({
  projectDir: DIR,
  room,
  identity: {id: ANA, name, agent: 'claude-code'},
  versions: {electron: '', node: ''},
  platform: 'win32',
  defaultRelay: RELAY,
  agents: [
    {id: 'claude-code', name: 'Claude Code', installed: true},
    {id: 'gemini-cli', name: 'Gemini CLI', installed: false},
  ],
});
const change = async (part: Partial<NonNullable<CrewsyncConfig['room']>>) => {
  if (room) room = {...room, ...part};
  return {ok: true};
};

let laptop: LaptopSettings = {
  mode: 'dark', accent: 'violet', layout: 'new', messageBox: true, messageFloat: false, starterPrompt: true, tour: false, onClose: 'ask', mini: false, record: false, letReplay: 'ask',
  severalProjects: true, editor: true, shareCursor: false, pairRequests: false, projectsFolder: 'C:\\Users\\Ana\\CrewSync', autosave: true, history: true, copyPrompts: true, aiMessages: true,
  terminals: true, skills: true, lending: true, stuckAlarm: true, calls: true, drawing: true, explore: true, why: true, previewLink: true, devices: true, lookCheck: true, shelf: true, practice: true,
  phoneApprove: false, planCheck: false, relayRace: true, raceAuto: false, watching: true, smallLane: true, todo: true, teachMe: true, searchFiles: true, told: true, unused: true, whatIf: true,
  riskyWarning: true, errorCatcher: true, autoBugs: false, linkCheck: true, slowNet: true, textEdit: true, tuner: true, demoVideo: true, serverGroups: true, portHelp: true, beforeAfter: true,
  autoStarter: true, proofOfDone: true, quoteTerminal: true, callNotes: true, setupCheck: true, connectionCheck: true, projectPage: true, templates: true, splitWork: true, scorecard: true, deadEnds: true,
  freshStart: true, swapSeats: true, pretendUser: true, manyVisitors: true, quickCapture: false, captureKeys: 'CommandOrControl+Alt+C', theme: 'paper', textSize: 100, lowPower: 'off', teachLevel: 'new',
  shortSidebar: true, sideBySide: true, sendFiles: true, checklists: true, dragTasks: true, linkPreviews: false, roomFile: true, talkToAi: false, promptHelper: true, keepAwake: false, tidyCode: true,
  tidyOnSave: false, envExample: true, readmeWriter: true, bigPicture: true, reportProblem: true, whatsNew: false, quiet: false, quietFrom: '22:00', quietTo: '08:00', seenVersion: '0.8.1',
};
const laptopChanged = signal<[LaptopSettings]>();

const filesChanged = signal<[]>();
const historyChanged = signal<[]>();
const guardChanged = signal<[]>();
const turns: Array<{id: string; at: number; text: string; paths: string[]; before: Map<string, string>; after: Map<string, string>; isUndone: boolean}> = [];
const last = new Map(files);
changed.on((path, by) => {
  if (by === 'ai') {
    let t = turns.at(-1);
    if (!t || t.isUndone || Date.now() - t.at > 60_000) turns.push((t = {id: crypto.randomUUID(), at: Date.now(), text: path.startsWith('src/') ? 'Round the trip total to the nearest 10' : 'Make the headings green', paths: [], before: new Map(), after: new Map(), isUndone: false}));
    if (!t.before.has(path)) {
      t.paths.push(path);
      t.before.set(path, last.get(path) ?? '');
    }
    t.after.set(path, files.get(path) ?? '');
  }
  last.set(path, files.get(path) ?? '');
  filesChanged.emit();
  historyChanged.emit();
  guardChanged.emit();
});

let git = {commit: true, aiMessages: false, shareStatus: false, changelog: true, github: false, repo: ''};
let guard = {followRules: true, rulesSeen: 0, guardProtected: true, brain: true, brainFile: false, undo: true, timeMachine: true};
let quality = {checks: true, depGuard: true, merge: true, mergeAi: false, reviews: false, reviewsSince: 0, snapshots: true};
let ahead = {clash: true, contract: true, versions: true, secrets: true, tryout: true};
let app = {updates: true, links: true};
const qualityChanged = signal<[]>();
const commits = [
  {at: began - 5 * DAY, by: 'Ana', text: 'Start the trip planner', add: ['README.md', 'package.json', 'server.mjs', 'src/trips.mjs'], gone: [], touched: []},
  {at: began - 4 * DAY, by: 'Ben', text: 'The first page', add: ['public/index.html', 'public/style.css'], gone: [], touched: []},
  {at: began - 3 * DAY, by: 'Ana', text: 'Work out what each person pays', add: ['src/costs.mjs', 'test/costs.test.mjs'], gone: [], touched: ['server.mjs']},
  {at: began - 2 * DAY, by: 'Ben', text: 'Show every trip on the first page', add: ['public/app.js'], gone: [], touched: ['public/index.html', 'public/style.css']},
  {at: began - 1 * DAY, by: 'Ana', text: 'Packing list', add: ['packing.md'], gone: [], touched: ['src/trips.mjs']},
];
let local: Awaited<ReturnType<CrewsyncApi['teamwork']['data']>> = {costs: {tasks: [], pending: []}, seen: {}};
const shelf: Record<string, {src: string; path: string}> = {};
let practice: Awaited<ReturnType<CrewsyncApi['practice']['view']>> = {on: false, changes: []};
let templates = [{name: 'Small web app', at: began - 9 * DAY, size: 18_400}];
let isLinkOn = false;
const linkChanged = signal<[]>();
const linkView = () => ({state: isLinkOn ? ('on' as const) : ('off' as const), visits: 0, ...(isLinkOn ? {app: APP_URL, url: 'https://example.invalid/not-a-real-link', until: Date.now() + 3_600_000} : {})});

const colours = () => {
  const css = files.get('public/style.css') ?? '';
  const uses = new Map<string, number>();
  for (const [c] of css.matchAll(/#[0-9a-f]{3,6}\b/gi)) uses.set(c, (uses.get(c) ?? 0) + 1);
  const role = (c: string) => (css.includes(`color: ${c}`) && !css.includes(`background: ${c}`) ? 'text' : css.includes(`solid ${c}`) ? 'line' : 'background');
  return [...uses].map(([value, n]) => ({value, names: [], role: role(value), uses: n}));
};
const person = (deps: null = null) => ({checks: 'ready' as const, run: null, deps, heardAt: Date.now()});

export const bridge: CrewsyncApi = {
  phones: async () => ({ok: false, error: NOT_HERE}),
  bridge: async () => ({ok: true, on: false, service: null, events: [], kept: true}),
  onBridgeChanged: never(),
  guard: {
    settings: async () => guard,
    set: async c => {
      guard = {...guard, ...c};
      guardChanged.emit();
      return true;
    },
    room: () => {},
    brain: async () => ({text: (state().notes ?? []).map(n => `- ${n.text}`).join('\n'), blocked: false}),
    undoList: async () => ({
      turns: turns.toReversed().map(t => ({id: t.id, at: t.at, text: t.text, canPutBack: t.isUndone, files: t.paths.map(path => ({path, kind: 'changed' as const, state: t.isUndone ? ('undone' as const) : files.get(path) === t.after.get(path) ? ('ready' as const) : ('since' as const)}))})),
      leftovers: [],
    }),
    undoTurn: async (id, mode) => {
      const t = turns.find(x => x.id === id);
      if (!t) return {ok: false, done: 0, since: [], error: 'That change is gone'};
      const since = t.paths.filter(p => files.get(p) !== t.after.get(p));
      if (since.length && mode === 'ask') return {ok: false, done: 0, since};
      const go = mode === 'rest' ? t.paths.filter(p => !since.includes(p)) : t.paths;
      t.isUndone = true;
      for (const p of go) write(p, t.before.get(p) ?? '', 'me');
      return {ok: true, done: go.length, since: []};
    },
    putBack: async id => {
      const t = turns.find(x => x.id === id);
      if (!t) return {ok: false, done: 0, since: [], error: 'That change is gone'};
      t.isUndone = false;
      for (const p of t.paths) write(p, t.after.get(p) ?? '', 'me');
      return {ok: true, done: t.paths.length, since: []};
    },
    undoFor: async () => ({ok: false, done: 0, since: [], error: NOT_HERE}),
    leftover: async () => ({ok: true, done: 1, since: []}),
    time: async () => ({on: guard.timeMachine, away: null, oldest: began - 3 * 3_600_000, snapshots: 14, bytes: 61_000, limit: 50_000_000, problem: null}),
    goTo: no,
    comeBack: yes,
    clearTime: async () => true,
    onChanged: guardChanged.on as never,
  },
  quality: {
    view: async () => ({settings: quality, me: person(), commands: {build: 'npm run build', test: 'npm test'}, people: {[BEN]: person()}, askedAt: 0, snapshots: []}),
    set: async c => {
      quality = {...quality, ...c};
      qualityChanged.emit();
    },
    names: () => {},
    checkEveryone: nothing,
    stopCheck: nothing,
    settle: nothing,
    merge: no,
    mergeAi: no,
    mergeSave: no,
    mergeClose: () => {},
    review: no,
    prepareSnapshot: async i => ({id: 'preview', snapshot: {error: i.error, steps: i.steps, terminal: i.terminal, files: i.files.map(path => ({path, text: files.get(path) ?? ''}))}, leftOut: [], bytes: 900}),
    sendSnapshot: async () => ({ok: false, why: NOT_HERE}),
    openSnapshot: async () => null,
    removeSnapshot: nothing,
    showSnapshotFolder: nothing,
    onChanged: qualityChanged.on,
    onSnapshot: never(),
  },
  ahead: {
    view: async () => ({settings: ahead, hasGit: true, on: {[BEN]: {clash: true, contract: true, versions: true, secrets: true}}, clashes: [], broken: [], gaps: [], missing: [], incoming: [], asked: [], swapped: null}),
    set: async c => {
      ahead = {...ahead, ...c};
      qualityChanged.emit();
    },
    install: no,
    addSetting: no,
    ignoreSetting: nothing,
    prepareTry: no,
    sendTry: nothing,
    answerTry: nothing,
    stopTry: nothing,
    swapFiles: async () => ({hasGit: true, files: uncommitted(), left: []}),
    swapPlan: nothing,
    swapGo: nothing,
    onChanged: qualityChanged.on,
    onTooBig: never(),
    onSwapped: never(),
  },
  links: {preview: async () => null, open: nothing},
  care: {
    isAwake: async () => false,
    onAwake: never(),
    whatsNew: async () => null,
    problem: () => {},
    report: async () => `CrewSync preview\n\n${NOT_HERE}`,
    reportPage: nothing,
    saveSettings: no,
    openSettings: no,
  },
  isProjectSecret: () => false,
  coverProjectSecrets: text => text,
  clearer: async text => ({ok: true, text: `${text.trim().replace(/^./, c => c.toUpperCase())}. Tell me which files you will change first, change only those, and run the tests when you are done.`}),
  docs: {env: async () => null, saveEnv: no, readme: async () => ({ok: true, text: files.get('README.md') ?? '', file: 'README.md', isNew: false}), saveReadme: async text => (write('README.md', text, 'me'), {ok: true})},
  tidyOptions: async () => ({}),
  saveRoomFile: no,
  projects: {
    view: async () => ({
      open: [{key: 'here', dir: DIR, here: true, visible: true, startedAt: began, summary: {project: 'Trip planner', inRoom: !!room, crew: [], needsYou: [], unread: 0, spent: 0}}],
      recent: [{dir: 'C:\\Users\\Ana\\CrewSync\\Reading list', name: 'Reading list'}],
      spentElsewhere: 0,
    }),
    open: async () => ({ok: false}),
    page: async () => ({
      folder: 'C:\\Users\\Ana\\CrewSync',
      suggested: 'C:\\Users\\Ana\\CrewSync',
      current: DIR,
      projects: [
        {dir: DIR, name: 'Trip planner', inRoom: !!room, at: began, isOpen: true, isHere: true, online: 2, unread: 0, needsYou: false},
        {dir: 'C:\\Users\\Ana\\CrewSync\\Reading list', name: 'Reading list', inRoom: false, at: began - 6 * DAY, isOpen: false, isHere: false, online: 0, unread: 0, needsYou: false},
      ],
    }),
    showFolder: no,
    pickFolder: async () => null,
    setFolder: no,
    make: no,
    onChanged: never(),
  },
  shelf: {sync: async () => shelf},
  drawing: {keep: nothing},
  publicLink: {
    get: async () => linkView(),
    start: no,
    stop: async () => {
      isLinkOn = false;
      linkChanged.emit();
    },
    onChange: never(),
  },
  lookCheck: {run: no, stop: nothing},
  limits: {get: async () => ({five: {used: 22, resets: began + 3 * 3_600_000}, week: {used: 31, resets: began + 4 * DAY}, at: began}), onChanged: never(), onWatch: never()},
  calls: {
    sources: async () => [],
    choose: async () => false,
    speechReady: async () => false,
    getSpeech: no,
    speechFiles: async () => null,
    onSpeechProgress: never(),
    keepNotes: async () => null,
    summary: no,
  },
  explore: {
    map: async () => ({
      left: 0,
      hasGit: true,
      files: [...files].map(([path, text]) => ({
        path,
        uses: path === 'server.mjs' ? ['src/trips.mjs', 'src/costs.mjs'] : path === 'test/costs.test.mjs' ? ['src/costs.mjs'] : path === 'public/index.html' ? ['public/style.css', 'public/app.js'] : [],
        fixes: path === 'server.mjs' ? 2 : 0,
        changes: path === 'public/style.css' ? 9 : path.startsWith('src/') ? 5 : Math.min(4, Math.round(text.length / 300)),
        ...(path === 'public/style.css' ? {risk: 'often' as const} : {}),
      })),
    }),
    find: async query => {
      const q = query.trim().toLowerCase();
      return q ? [...files].flatMap(([path, text]) => text.split('\n').flatMap((l, i) => (l.toLowerCase().includes(q) ? [{path, line: i + 1, text: l.trim()}] : []))).slice(0, 60) : [];
    },
    unused: async () => [{path: 'packing.md', size: (files.get('packing.md') ?? '').length, at: began - DAY}],
    growth: async () => commits,
    why: async path => (path.startsWith('src/') ? {asked: 'Work out what each person pays', askedAt: began - 3 * DAY, by: 'Ana', at: began - 3 * DAY, commit: 'Work out what each person pays', isSaved: true} : {by: 'Ben', at: began - 2 * DAY, commit: 'Show every trip on the first page', isSaved: true}),
    saveVideo: no,
    savePage: no,
  },
  templates: {
    list: async () => templates,
    save: async n => (templates.push({name: n, at: Date.now(), size: [...files.values()].join('').length}), {ok: true}),
    add: no,
    share: no,
    remove: async n => ((templates = templates.filter(t => t.name !== n)), {ok: true}),
  },
  lowPower: {get: async () => false, onChange: never()},
  capture: {projects: async () => [{key: 'here', name: 'Trip planner'}], state: async () => ({isOn: false, keys: laptop.captureKeys, error: null}), onState: never(), open: () => {}, close: () => {}, height: () => {}, screen: async () => null, send: no, onCaptured: never()},
  appTools: {
    frame: async () => null,
    picture: async () => null,
    checkLinks: async () => (await wait(700), isServerUp ? {ok: true, pages: 1, links: 0, pictures: 0, problems: [], left: 0, noInternet: false} : {ok: false, error: 'Start the dev server first'}),
    stopLinks: nothing,
    manyVisitors: no,
    stopVisitors: nothing,
    pretendVisitor: no,
    stopPretending: nothing,
    onPretendStep: never(),
    speed: web.speed,
    edit: web.edit,
    onText: web.onText.on,
    findText: async old => {
      const paths = [...files].filter(([p, t]) => p.startsWith('public/') && t.includes(old)).map(([p]) => p);
      const [path] = paths;
      if (!path) return {kind: 'none'};
      return paths.length > 1 ? {kind: 'many', paths} : {kind: 'one', path, line: (files.get(path) ?? '').split(old)[0]!.split('\n').length};
    },
    changeText: async (old, next) => {
      const path = [...files].find(([p, t]) => p.startsWith('public/') && t.includes(old))?.[0];
      if (!path) return {ok: false, error: 'Those words are not in the files'};
      write(path, (files.get(path) ?? '').replace(old, () => next), 'me');
      return {ok: true, path};
    },
    styles: async () => (web.state().url ? {colours: colours(), corners: true} : null),
    tune: () => {},
    colours: async (map, really) => {
      const css = files.get('public/style.css') ?? '';
      const missing = Object.keys(map).filter(c => !css.includes(c));
      if (really) write('public/style.css', Object.entries(map).reduce((t, [a, b]) => t.replaceAll(a, b), css), 'me');
      return {paths: ['public/style.css'], missing};
    },
  },
  appErrors: {get: async () => [], clear: nothing, onChange: never()},
  practice: {
    view: async () => practice,
    start: async () => ((practice = {on: true, since: Date.now(), folder: `${DIR} practice`, changes: []}), {ok: true}),
    startAi: no,
    patch: async () => null,
    accept: async () => ({ok: true, count: 0}),
    stop: async () => ((practice = {on: false, changes: []}), {ok: true}),
  },
  saved: {
    history: async () => ({isOn: laptop.history, files: [...allVersions()].map(([path, v]) => ({path, versions: v.length, at: v[0]?.at ?? began, isGone: false}))}),
    onChanged: historyChanged.on,
    versions: async path => versions(path).map(v => ({at: v.at, since: v.since, hash: hash(v.text), size: v.text.length})),
    read: async (path, h) => {
      const v = versions(path).find(x => hash(x.text) === h);
      return v ? {text: v.text, patch: patchOf(path, v.text, files.get(path) ?? '')} : null;
    },
    restore: async (path, h) => {
      const v = versions(path).find(x => hash(x.text) === h);
      if (v) write(path, v.text, 'me');
      return v ? {ok: true} : {ok: false, error: 'That version is gone'};
    },
    clear: async () => {
      allVersions().clear();
      historyChanged.emit();
    },
    copy: no,
    zip: no,
  },
  freshStart: no,
  onFreshStep: never(),
  onPromptCopied: never(),
  terminalIsIdle: async id => pty.get(id)?.isIdle ?? true,
  laptop: {
    get: async () => laptop,
    set: async c => {
      laptop = {...laptop, ...c};
      laptopChanged.emit(laptop);
      return laptop;
    },
    onChanged: laptopChanged.on,
  },
  crewNow: () => {},
  editor: {
    open: async path => {
      const text = files.get(path);
      return text === undefined ? {ok: false, error: 'That file is gone'} : {ok: true, text, hash: hash(text), draft: null, canShareCursor: false};
    },
    changed: async (path, h) => {
      const text = files.get(path);
      return text === undefined ? 'gone' : hash(text) === h ? null : {text, hash: hash(text)};
    },
    save: async (path, text, h, over) => {
      const now = files.get(path) ?? '';
      if (hash(now) !== h && over !== hash(now)) return {ok: false, error: 'Someone changed this file while you had it open', changed: {text: now, hash: hash(now)}};
      write(path, text, 'me');
      return {ok: true, hash: hash(text)};
    },
    keepDraft: () => {},
    cursor: () => {},
    onCursor: never(),
  },
  pair: {view: async () => ({request: null, guest: null, mine: null, last: null}), onView: never(), ask: () => {}, allow: async () => false, refuse: () => {}, type: () => {}, stop: () => {}, dismiss: () => {}},
  replay: {term: () => {}, view: async () => ({asks: [], keepers: [], mine: []}), onView: never(), decide: () => {}, list: async () => [], read: async () => null, remove: nothing, onChanged: never()},
  tray: {summary: () => {}, view: async () => [], onMini: never(), open: () => {}, away: () => {}, height: () => {}, lookingNow: async () => true, onLooking: never(), onCloseAsked: never(), close: nothing},
  config: async () => config(),
  memberKey: async () => null,
  setName: async n => ((name = n), {ok: true}),
  createRoom: async () => {
    const roomId = newRoom();
    const n = roomNumber();
    room = {relay: RELAY, roomId, sharing: true, files: true, aiStatus: true};
    // As if the invite had been sent and Ben typed the code.
    setTimeout(() => n === roomNumber() && state().members.some(m => m.id === ANA && !m.hasLeft) && benArrives(PROTOCOL_VERSION), 8000);
    return {ok: true};
  },
  joinRoom: no,
  makeInvite: async () => ({ok: true, data: {code: 'DEMO-ONLY', expiresAt: Date.now() + DAY}}),
  leaveRoom: async () => ((room = null), {ok: true}),
  projectFiles: async () => [...files.keys()].sort(),
  switchProject: async () => ({ok: false}),
  setSharing: async on => change({sharing: on}),
  files: {
    review: async () => null,
    view: async () => ({enabled: !!room?.files, auto: true, shared: files.size, inbox: [], heldBack: [], restorePoints: []}),
    enable: async on => (await change({files: on}), filesChanged.emit(), {ok: true}),
    setAuto: () => Promise.resolve(),
    bringIn: async () => 0,
    keepMine: () => Promise.resolve(),
    goBack: async () => false,
    peer: () => {},
    connected: () => {},
    onSend: never(),
    onChanged: filesChanged.on as never,
    onActivity: never(),
  },
  focusWindow: () => {},
  askAi: async question => (await wait(900), {ok: true, text: `This is where your own AI answers "${question.slice(0, 80)}". In this preview I am only a script. Try Start Claude Code in the terminal for a longer demo.`}),
  splitWork: async goal => (
    await wait(900),
    {
      ok: true,
      tasks: [
        {person: BEN, task: `The page for: ${goal.slice(0, 60)}`, detail: 'What people see and press', role: 'Frontend', why: 'Ben did the first page'},
        {person: ANA, task: `The data for: ${goal.slice(0, 60)}`, detail: 'What it keeps and works out, with a test', role: 'Backend', why: 'You did the costs'},
      ],
    }
  ),
  kickoff: async () => (
    await wait(900),
    {
      ok: true,
      plan: {
        tasks: [
          {title: 'Let a trip be shared by link', role: 'Backend', kind: 'task'},
          {title: 'A share button on each trip', role: 'Frontend', kind: 'task'},
        ],
        notes: [{kind: 'decision', text: 'A shared trip can be read, not changed'}],
        roles: [
          {person: 'Ana', role: 'Backend'},
          {person: 'Ben', role: 'Frontend'},
        ],
      },
    }
  ),
  setAiBackup: async on => change({aiBackup: on}),
  setAutoWork: async on => change({autoWork: on}),
  setAutoWorkLimit: async n => change({autoWorkLimit: n}),
  setAiStatus: async on => change({aiStatus: on}),
  feedAi: async (id, text) => {
    const claude = pty.get(id)?.claude ?? pty.get('mine')?.claude;
    if (!claude) return {ok: false, error: 'Press Start Claude Code first'};
    claude.ask(text);
    return {ok: true};
  },
  teamwork: {
    set: async t => change({teamwork: {...room?.teamwork, ...t}}),
    insertPrompt: async (id, text) => (pty.get(id)?.write(text), {ok: true}),
    answer: async () => ({ok: false, error: NOT_HERE, costUSD: 0}),
    data: async () => local,
    save: c => {
      local = {...local, ...c};
    },
  },
  startPreview: async (id, how) => {
    const t = pty.get(id);
    if (!t) return {ok: false, error: 'The preview terminal is not running'};
    if (!isServerUp) void t.type(`npm run ${how?.script || 'dev'}`);
    else setTimeout(() => previewUrl.emit(APP_URL), 50);
    return {ok: true, command: `npm run ${how?.script || 'dev'}`};
  },
  previewState: async id => ({isIdle: pty.get(id)?.isIdle ?? true, byHand: false, isClash: false, clash: null}),
  servers: async () => [{id: 'dev', name: 'dev', project: 'Trip planner', isHere: true, command: 'npm run dev', port: PORT, isInstalled: true, isUp: isServerUp}],
  startServer: async terminal => {
    const t = pty.get(terminal);
    if (!t) return {ok: false, isEarly: true, error: 'The terminal is still opening'};
    void t.type('npm run dev');
    return {ok: true};
  },
  portUser: async () => null,
  serverPort: async () => (isServerUp ? PORT : null),
  onServerUrl: serverUrl.on,
  devScripts: async () => ({scripts: ['dev', 'test', 'build'], usual: 'dev', isInstalled: true}),
  appSettings: async () => ({...app, version: '0.8.2', installed: true}),
  setAppSettings: async c => {
    app = {...app, ...c};
  },
  updates: {view: async () => ({state: 'current'}), check: nothing, install: async () => false, onChanged: never()},
  link: {pending: async () => null, done: () => {}, onLink: never()},
  browser: web.browser,
  appShare: {view: async () => ({mine: null, watching: [], others: []}), start: no, stop: nothing, leave: nothing, open: no, onChanged: never()},
  pictures: {take: async () => null, keep: no, get: no},
  chatFiles: {choose: async () => [], dropped: async list => list.map(() => ({ok: false as const, error: NOT_HERE})), has: async () => false, get: no, save: no, show: nothing, onProgress: never()},
  git: {
    settings: async () => git,
    setSettings: async c => (git = {...git, ...c}),
    view: async () => ({state: 'ok', root: DIR, branch: 'main', files: uncommitted().map(path => ({path, kind: committed.has(path) ? ('changed' as const) : ('new' as const), stamp: hash(files.get(path) ?? '')})), more: 0, unpushed: 0, behind: 0, push: null, cantPush: 'This pretend project has nowhere to push to'}),
    init: yes,
    counts: async () => ({branch: 'main', changed: uncommitted().length, unpushed: 0}),
    diff: async path => ({patch: patchOf(path, committed.get(path) ?? '', files.get(path) ?? ''), isText: true}),
    message: async paths => ({text: paths.some(p => p.startsWith('src/')) ? 'Round the trip total to the nearest 10' : `Change ${paths.map(p => p.split('/').at(-1)).join(' and ')}`, byAi: false}),
    commit: async list => {
      for (const {path} of list) committed.set(path, files.get(path) ?? '');
      filesChanged.emit();
      return {ok: true, commit: 'a1b2c3d'};
    },
    push: no,
    changelog: {
      draft: async tasks => ({file: 'CHANGELOG.md', exists: files.has('CHANGELOG.md'), items: tasks.map(t => ({kind: t.kind === 'bug' ? ('fixed' as const) : ('added' as const), text: t.title, from: 'board' as const})) as never}),
      preview: async (heading, items) => ({ok: true, patch: patchOf('CHANGELOG.md', files.get('CHANGELOG.md') ?? '', `# Changelog\n\n## ${heading}\n\n${items.map(i => `- ${i.text}`).join('\n')}\n`), basedOn: ''}),
      write: async (heading, items) => (write('CHANGELOG.md', `# Changelog\n\n## ${heading}\n\n${items.map(i => `- ${i.text}`).join('\n')}\n`, 'me'), {ok: true}),
    },
    github: {view: async () => null, stillOpen: async () => [], draftPull: no, closeIssue: no, openPull: no, show: nothing},
  },
  onPreviewUrl: previewUrl.on as never,
  startAi: async (id, agent) => {
    const t = pty.get(id);
    if (!t) return {ok: false, error: 'The terminal is not running'};
    if (agent !== 'claude-code') return {ok: false, error: 'This preview only has a demo of Claude Code'};
    if (!t.isIdle) return {ok: false, error: 'Something is already running in this terminal'};
    act(ANA, {type: 'activity', text: 'started Claude Code'});
    void t.type('claude');
    return {ok: true, command: 'claude'};
  },
  keepStarter: nothing,
  doctor: async () => [
    {id: 'node', label: 'Node.js', state: 'ok', text: 'Ready'},
    {id: 'git', label: 'Git', state: 'ok', text: 'Ready'},
    {id: 'claude', label: 'Claude Code', state: 'ok', text: 'A demo in this preview'},
  ],
  reach: async () => ({internet: true, relay: true, ms: 38}),
  pty: {
    spawn: async (id, cols) => (pty.spawn(id, cols), {ok: true, shell: 'PowerShell'}),
    write: (id, text) => pty.get(id)?.write(text),
    resize: (id, cols) => pty.get(id)?.resize(cols),
    kill: id => pty.kill(id),
    onData: data.on as never,
    onExit: exited.on as never,
  },
};
