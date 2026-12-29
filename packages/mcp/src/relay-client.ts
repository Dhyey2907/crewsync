// Keeps one live connection to the relay so the room sees this person as online,
// and holds the latest room state for the MCP tools to read.
import {PROTOCOL_VERSION, systemOf, type ClientMessage, type RoomState, type ServerMessage} from '@crewsync/shared';
import {crewsyncHome, projectDir, type Identity, type RoomConfig} from './config';
import {holdsProjectSecret} from './env-file';
import {memberKey} from './member-key';

export class RelayClient {
  state: RoomState | null = null;
  connected = false;
  lastError: string | null = null;
  private ws: WebSocket | null = null;
  private waiters: Array<(m: ServerMessage) => boolean> = [];
  private closed = false;

  constructor(
    private room: RoomConfig,
    private me: Identity,
  ) {}

  connect(): Promise<void> {
    const url = `${this.room.relay.replace(/^http/, 'ws')}/rooms/${this.room.roomId}/ws`;
    return new Promise(resolve => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = setTimeout(resolve, 5000);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onopen = () => {
        this.connected = true;
        this.lastError = null;
        this.send({type: 'hello', version: PROTOCOL_VERSION, member: {...this.me, system: systemOf(process.platform)}, key: memberKey(crewsyncHome(), this.room.relay)});
      };
      ws.onmessage = e => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'state') {
          this.state = msg.state;
          done();
        }
        if (msg.type === 'error') {
          this.lastError = msg.message;
          // Refused by the room (left it, or no invite): stop trying until the settings change.
          if (/left this room|invite only/.test(msg.message)) {
            this.state = null;
            this.closed = true;
            done();
          }
        }
        this.waiters = this.waiters.filter(w => !w(msg));
      };
      ws.onerror = () => {
        this.lastError = `Can't reach the relay at ${this.room.relay}`;
        done();
      };
      ws.onclose = e => {
        this.connected = false;
        if (e.code === 4001) {
          // The relay closed us because this person left the room.
          this.state = null;
          this.closed = true;
          this.lastError = 'You left this room.';
        }
        if (!this.closed) setTimeout(() => void this.connect(), 3000);
      };
    });
  }

  /** A value from the project's own .env file never goes to the room, whatever tool it came through. */
  private refused(msg: ClientMessage): boolean {
    if (msg.type === 'hello' || !holdsProjectSecret(JSON.stringify(msg), projectDir())) return false;
    this.lastError = "Not sent: it contains a value from this project's .env file. Say it without the value.";
    return true;
  }

  send(msg: ClientMessage) {
    if (this.refused(msg)) return;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Send and wait for the first reply that `match` accepts. */
  request<T extends ServerMessage>(msg: ClientMessage, match: (m: ServerMessage) => m is T, timeoutMs = 5000): Promise<T> {
    if (this.refused(msg)) return Promise.reject(new Error(this.lastError!));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The relay did not answer in time')), timeoutMs);
      this.waiters.push(m => {
        if (!match(m)) return false;
        clearTimeout(timer);
        resolve(m);
        return true;
      });
      this.send(msg);
    });
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }
}
