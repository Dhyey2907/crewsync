// The pretend room. It uses the real room rules from the relay, running in this page: claims, notes, chat,
// the board and votes behave as they do in the app. Ben is a script, and nothing leaves the page.
import {parseClientMessage, stateFor, type ClientMessage, type ServerMessage} from '@crewsync/shared';
import {RoomCore, type Reply} from '../../packages/relay/src/room-core';
import {files, write} from './project';
import {signal, wait} from './wire';

export const ANA = 'ana-pretend-laptop';
export const BEN = 'ben-pretend-laptop';
export const ROOM = 'preview0000000000000000000000000';
export const RELAY = 'https://preview.invalid';

let core = new RoomCore(ROOM);
let rooms = 0;
/** After leaving, a new room is a new one: it does not remember the old one, or that Ana left it. */
export function newRoom(): string {
  const id = `${ROOM.slice(0, -4)}${String(++rooms).padStart(4, '0')}`;
  core = new RoomCore(id);
  return id;
}
/** Which room this is, so that something planned for the old one does not happen in the new one. */
export const roomNumber = () => rooms;
const sockets = new Set<PretendSocket>();
export const said = signal<[msg: ClientMessage]>();
/** Who is in the room right now, for the drawing around the preview. */
export const presence = signal<[who: {ana: boolean; ben: boolean}, tags: Array<{file: string; who: 'ana' | 'ben'}>]>();
export const state = () => core.state;

function deliver(replies: Reply[], sender: PretendSocket | null) {
  for (const {to, msg} of replies) {
    for (const s of sockets) {
      if (to === 'sender' ? s !== sender : to === 'others' ? s === sender : to !== 'all' && to.member !== ANA) continue;
      s.hear(msg.type === 'state' ? {...msg, state: stateFor(msg.state, ANA)} : msg);
    }
  }
  const on = (id: string) => core.state.members.some(m => m.id === id && m.online && !m.hasLeft);
  const tags = core.state.claims.map(c => ({file: c.path.split('/').at(-1) ?? c.path, who: c.owner === ANA ? ('ana' as const) : ('ben' as const)}));
  presence.emit({ana: on(ANA), ben: on(BEN)}, tags.slice(0, 5));
}

/** Someone's laptop or AI does something in the room. Gives back what the room answered them. */
export function act(who: string, msg: ClientMessage, at = Date.now()): ServerMessage[] {
  const {replies} = core.handle(msg.type === 'hello' ? null : who, msg, at);
  deliver(replies, null);
  return replies.filter(r => r.to === 'sender').map(r => r.msg);
}

export function toAna(msg: ServerMessage) {
  for (const s of sockets) s.hear(msg);
}

/** Stands in for the browser's own WebSocket, and never opens a connection. */
export class PretendSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: {data: string}) => void) | null = null;
  onclose: ((e: {code: number}) => void) | null = null;
  private member: string | null = null;

  constructor() {
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      sockets.add(this);
      this.onopen?.();
    }, 250);
  }
  hear(msg: ServerMessage) {
    queueMicrotask(() => this.readyState === 1 && this.onmessage?.({data: JSON.stringify(msg)}));
  }
  send(text: string) {
    const msg = parseClientMessage(text);
    if (!msg) return this.hear({type: 'error', message: 'bad message'} as ServerMessage);
    const {replies, memberId} = core.handle(this.member, msg, Date.now());
    this.member = memberId;
    deliver(replies, this);
    said.emit(msg);
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    sockets.delete(this);
    if (this.member) deliver(core.disconnect(this.member, false, Date.now()), null);
    this.onclose?.({code: 1000});
  }
}

const hello = (id: string, name: string) => ({type: 'hello', version: 0, member: {id, name, agent: 'claude-code', system: id === ANA ? 'windows' : 'mac'}}) as ClientMessage;

/** What happened in this room before the visitor arrived. */
export function setTheScene(version: number) {
  const now = Date.now();
  const ago = (minutes: number) => now - minutes * 60_000;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const say = (who: string, minutes: number, msg: ClientMessage) => void core.handle(msg.type === 'hello' ? null : who, msg, ago(minutes));
  say(ANA, 190, {...hello(ANA, 'Ana'), version} as ClientMessage);
  say(BEN, 184, {...hello(BEN, 'Ben'), version} as ClientMessage);
  say(ANA, 183, {type: 'set_role', role: 'Backend'});
  say(BEN, 182, {type: 'set_role', role: 'Frontend'});
  say(ANA, 181, {type: 'track', on: true, tz});
  say(ANA, 180, {type: 'goal_set', text: 'First version our friends can use', date: new Date(now + 6 * 86_400_000).toISOString().slice(0, 10), tz});
  say(ANA, 176, {type: 'chat', text: 'I made the room. Take whatever you like from the board'});
  say(BEN, 174, {type: 'chat', text: 'Nice. I will do the page, you do the costs?'});
  say(ANA, 173, {type: 'chat', text: 'Deal'});
  say(ANA, 172, {type: 'add_note', kind: 'decision', text: 'Prices are whole rupees, no decimals'});
  say(ANA, 170, {type: 'board_add', kind: 'task', title: 'List the trips on the first page', role: 'Frontend'});
  say(ANA, 169, {type: 'board_add', kind: 'task', title: 'Round the trip total to the nearest 10', role: 'Backend', checks: ['Change the total', 'Add a test for it', 'Look at it in the browser']});
  say(BEN, 168, {type: 'board_add', kind: 'task', title: 'Bigger headings on the first page', role: 'Frontend'});
  say(BEN, 166, {type: 'board_add', kind: 'bug', title: 'Add a trip does nothing yet', detail: 'The button is there, but nothing happens when it is pressed.'});
  say(ANA, 165, {type: 'board_add', kind: 'task', title: 'Rain jacket is missing from the packing list', small: true});
  const task = (start: string) => core.state.board?.find(t => t.title.startsWith(start))?.id ?? '';
  say(BEN, 160, {type: 'board_take', id: task('List the trips')});
  say(BEN, 121, {type: 'board_done', id: task('List the trips'), result: 'The first page shows every trip with its total and what each person pays'});
  say(BEN, 119, {type: 'add_note', kind: 'discovery', text: 'server.mjs has to be started again after a change in src'});
  say(BEN, 80, {type: 'add_note', kind: 'dont-redo', text: 'Tried a map on the first page. Too slow on phones, so we left it out'});
  say(ANA, 62, {type: 'poll_add', question: 'What do we add next?', options: ['Sharing a trip', 'A packing list', 'Dark mode']});
  say(BEN, 58, {type: 'poll_vote', id: core.state.polls?.[0]?.id ?? '', option: 0});
  say(ANA, 50, {type: 'set_rules', text: 'Ask before adding a package.\nEvery change to src gets a test.'});
  say(BEN, 45, {type: 'prompt_save', title: 'Careful change', text: 'Read the file first, tell me what you will change, then change only that and run the tests.'});
  say(ANA, 44, {type: 'skill_save', title: 'How we write prices', text: 'Whole rupees with a comma, for example Rs 14,080. Never decimals.'});
  // Both have closed their laptops; the visitor opens Ana's, and Ben comes back a moment later.
  core.disconnect(BEN, false, ago(12));
  core.disconnect(ANA, false, ago(5));
}

export function benArrives(version: number) {
  act(BEN, {...hello(BEN, 'Ben'), version} as ClientMessage);
  const id = core.state.board?.find(t => t.title.startsWith('Bigger headings') && t.status === 'todo')?.id;
  if (id) act(BEN, {type: 'board_take', id});
  act(BEN, {type: 'ai_state', state: 'working', detail: 'Editing public/style.css'} as ClientMessage);
  act(BEN, {type: 'set_task', task: 'Bigger headings on the first page', files: ['public/style.css']});
  setTimeout(() => {
    act(BEN, {type: 'claim', paths: ['public/style.css'], reason: 'Bigger headings', minutes: 45});
    act(BEN, {type: 'chat', text: 'My Claude has style.css for a bit. The costs are all yours'});
  }, 1200);
}

let isFinishing = false;
/** Ben's AI finishes with the stylesheet and gives it back. */
export async function benFinishes(after: number) {
  if (isFinishing) return;
  isFinishing = true;
  await wait(after);
  write('public/style.css', (files.get('public/style.css') ?? '').replace('h1 { font-size: 40px;', 'h1 { font-size: 56px;').replace('article h2 { margin: 0; }', 'article h2 { margin: 0; font-size: 26px; }'), 'ben');
  act(BEN, {type: 'release', paths: ['public/style.css']});
  const id = core.state.board?.find(t => t.title.startsWith('Bigger headings') && t.status !== 'done')?.id;
  if (id) act(BEN, {type: 'board_done', id, result: 'The headings are bigger on the first page'});
  act(BEN, {type: 'ai_state', state: 'idle'} as ClientMessage);
  act(BEN, {type: 'set_task', task: null, files: []});
  act(BEN, {type: 'chat', text: 'style.css is free again'});
}

const REPLIES: Array<[RegExp, string]> = [
  [/style|css|colou?r|heading/i, 'Give my Claude a moment with style.css, then it is yours'],
  [/\b(hi|hey|hello)\b/i, 'Hey! I am a script in this preview, but this is how I would turn up'],
  [/cost|total|round|price/i, 'Costs are yours. I will pick up whatever you change'],
  [/\?/, 'Good question. The real me would have an answer, I am only a script here'],
];
let answered = 0;
said.on(msg => {
  const isBenHere = () => core.state.members.some(m => m.id === BEN && m.online && !m.hasLeft);
  void (async () => {
    if (msg.type === 'chat' && !msg.ai && !msg.forAi) {
      await wait(2200);
      if (!isBenHere()) return;
      const text = REPLIES.find(([r]) => r.test(msg.text))?.[1] ?? ['Got it', 'Sounds good to me', 'Okay, I will look at that after the headings'][answered++ % 3]!;
      act(BEN, {type: 'chat', text, ...(msg.to ? {to: ANA} : {}), ...(msg.thread ? {thread: msg.thread} : {})});
      if (/style|css|heading/i.test(msg.text)) void benFinishes(5000);
    }
    if (msg.type === 'handoff') {
      await wait(2500);
      const open = core.state.handoffs.findLast(h => h.to === BEN && h.status === 'open');
      if (open && isBenHere()) act(BEN, {type: 'handoff_answer', id: open.id, accept: true});
    }
    if (msg.type === 'poll_add') {
      await wait(2500);
      const poll = core.state.polls?.at(-1);
      if (poll && isBenHere()) act(BEN, {type: 'poll_vote', id: poll.id, option: 0});
    }
  })();
});
