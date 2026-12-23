// Who may keep whose terminal: asks teammates on behalf of this person, and answers when they ask.
import {parseReplayMessage, type ReplayMessage} from '@crewsync/shared';
import type {LaptopSettings} from './laptop-settings';
import type {Replays} from './replay';

/** The room as the window sees it now: who else is online. */
export type RoomNow = {connected: boolean; me: string | null; online: Array<{id: string; name: string}>};
type Person = {id: string; name: string};
export type ReplayView = {
  /** Waiting for my answer: may they keep my terminal? */
  asks: Person[];
  /** Keeping my terminal right now, with my yes. */
  keepers: Person[];
  /** People I asked, and what they said. */
  mine: Array<Person & {answer: 'waiting' | 'yes' | 'no'}>;
};

export class ReplayTalk {
  private room: RoomNow = {connected: false, me: null, online: []};
  private asked = new Map<string, 'waiting' | 'yes' | 'no'>();
  private askers = new Map<string, 'waiting' | 'yes' | 'no'>();
  /** My answers since CrewSync started, so a dropped connection doesn't ask me twice. */
  private remembered = new Map<string, boolean>();
  private rule: LaptopSettings['letReplay'] | null = null;

  constructor(
    private replays: Replays,
    private settings: () => LaptopSettings,
    private send: (m: ReplayMessage, to: string) => void,
    private changed: () => void,
  ) {}

  setRoom(room: RoomNow) {
    this.room = room;
    this.sync();
  }

  /** After any change: ask who is new, forget who is gone, follow the switches. */
  sync() {
    const {record, letReplay} = this.settings();
    const newRule = this.rule !== null && this.rule !== letReplay;
    this.rule = letReplay;
    if (newRule) this.remembered.clear(); // a new rule replaces the answers given one by one
    if (!this.room.connected) {
      this.asked.clear();
      this.askers.clear();
      this.replays.endAll();
      return this.changed();
    }
    const online = new Set(this.room.online.map(p => p.id));
    for (const id of [...this.asked.keys()]) {
      if (online.has(id) && record) continue;
      if (online.has(id)) this.send({kind: 'replay', state: 'off'}, id);
      this.asked.delete(id);
      this.replays.answer(id, false);
    }
    this.replays.setOn(record);
    if (record) {
      for (const id of online) {
        if (this.asked.has(id)) continue;
        this.asked.set(id, 'waiting');
        this.send({kind: 'replay', state: 'ask'}, id);
      }
    }
    for (const [id, was] of [...this.askers]) {
      if (!online.has(id)) this.askers.delete(id);
      else if (letReplay === 'no' && was !== 'no') this.tell(id, false);
      else if (letReplay === 'yes' && (was === 'waiting' || (newRule && was === 'no'))) this.tell(id, true);
    }
    this.changed();
  }

  onPeer(from: string, raw: unknown) {
    const m = parseReplayMessage(raw);
    if (!m || !this.room.online.some(p => p.id === from)) return;
    if (m.kind === 'replay_answer') {
      if (!this.asked.has(from)) return; // a yes to something I didn't ask changes nothing
      this.asked.set(from, m.allow ? 'yes' : 'no');
      this.replays.answer(from, m.allow);
      if (m.allow) this.send({kind: 'replay', state: 'on'}, from);
    } else if (m.state === 'off') {
      this.askers.delete(from);
    } else if (m.state === 'ask') {
      const rule = this.settings().letReplay;
      // "Stop" pressed for one person counts for the rest of this run, also when the rule is "always".
      const answer = rule === 'no' ? false : (this.remembered.get(from) ?? (rule === 'yes' ? true : undefined));
      if (answer === undefined) this.askers.set(from, 'waiting');
      else this.tell(from, answer);
    }
    this.changed();
  }

  /** My answer to one person. It can be changed at any time. */
  decide(id: string, allow: boolean) {
    if (!this.askers.has(id)) return;
    this.remembered.set(id, allow);
    this.tell(id, allow);
    this.changed();
  }

  private tell(id: string, allow: boolean) {
    this.askers.set(id, allow ? 'yes' : 'no');
    this.send({kind: 'replay_answer', allow}, id);
  }

  view(): ReplayView {
    const name = (id: string) => this.room.online.find(p => p.id === id)?.name ?? 'Someone';
    const who = (answer: string) => [...this.askers].filter(([, a]) => a === answer).map(([id]) => ({id, name: name(id)}));
    return {asks: who('waiting'), keepers: who('yes'), mine: [...this.asked].map(([id, answer]) => ({id, name: name(id), answer}))};
  }
}
