// Keeps one live connection to the relay so the room sees this person as online,
// and holds the latest room state for the MCP tools to read.
import {PROTOCOL_VERSION, type ClientMessage, type RoomState, type ServerMessage} from '@crewsync/shared';
import type {Identity, RoomConfig} from './config';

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
        this.send({type: 'hello', version: PROTOCOL_VERSION, member: this.me});
      };
      ws.onmessage = e => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'state') {
          this.state = msg.state;
          done();
        }
        if (msg.type === 'error') this.lastError = msg.message;
        this.waiters = this.waiters.filter(w => !w(msg));
      };
      ws.onerror = () => {
        this.lastError = `Can't reach the relay at ${this.room.relay}`;
        done();
      };
      ws.onclose = () => {
        this.connected = false;
        if (!this.closed) setTimeout(() => void this.connect(), 3000);
      };
    });
  }

  send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Send and wait for the first reply that `match` accepts. */
  request<T extends ServerMessage>(msg: ClientMessage, match: (m: ServerMessage) => m is T, timeoutMs = 5000): Promise<T> {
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
