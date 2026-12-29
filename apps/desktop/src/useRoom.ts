// Live room state for the window: one WebSocket to the relay, as this person.
import {useCallback, useEffect, useRef, useState} from 'react';
import {PROTOCOL_VERSION, systemOf, terminalEnd, type ClientMessage, type RoomState, type ServerMessage} from '@crewsync/shared';
import type {CrewsyncConfig} from '../electron/preload';
import {receivePhoto} from './photos';

/** How much of each terminal this window remembers, to scroll back in. */
const HISTORY = 200_000;

/** Other people's terminal output as it arrives, with a short history for panes opened later. */
export class TermStore {
  private buffers = new Map<string, string>();
  private listeners = new Set<(from: string, data: string | null) => void>();
  history(from: string) {
    return this.buffers.get(from) ?? '';
  }
  has(from: string) {
    return this.buffers.has(from);
  }
  push(from: string, data: string) {
    // What an older relay kept can start in the middle of a message: leave out that half.
    const at = this.buffers.has(from) ? 0 : data.search(/\x1b\[8;\d+;\d+t/);
    if (at > 0) data = data.slice(at);
    this.buffers.set(from, terminalEnd((this.buffers.get(from) ?? '') + data, HISTORY));
    for (const l of this.listeners) l(from, data);
  }
  clear() {
    for (const from of [...this.buffers.keys()]) this.stop(from);
  }
  stop(from: string) {
    this.buffers.delete(from);
    for (const l of this.listeners) l(from, null);
  }
  subscribe(l: (from: string, data: string | null) => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export type RoomStatus = 'no-room' | 'paused' | 'connecting' | 'connected' | 'offline';

export function useRoom(config: CrewsyncConfig | null, onRemoved?: (byName: string, isClosed: boolean) => void) {
  const onRemovedRef = useRef(onRemoved);
  onRemovedRef.current = onRemoved;
  const stateRef = useRef<RoomState | null>(null);
  // Reconnect only when something that matters for the connection changes (not, say, the files switch).
  const roomKey = config
    ? JSON.stringify([config.room?.relay, config.room?.roomId, config.room?.sharing !== false, config.identity?.id, config.identity?.name])
    : null;
  const configRef = useRef(config);
  configRef.current = config;
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [lastError, setLastError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const terms = useRef(new TermStore()).current;
  const [sharers, setSharers] = useState<string[]>([]);
  const peerListeners = useRef(new Set<(from: string, payload: unknown) => void>()).current;
  const peers = useRef({onPeer: (l: (from: string, payload: unknown) => void) => (peerListeners.add(l), () => void peerListeners.delete(l))}).current;

  useEffect(() => {
    const config = configRef.current;
    if (!config) return;
    const {room, identity} = config;
    // Changing rooms, leaving or pausing: forget everything about the previous room first.
    setState(null);
    setSharers([]);
    terms.clear();
    if (!room || !identity) return setStatus('no-room');
    if (room.sharing === false) return setStatus('paused');
    let ws: WebSocket | null = null;
    let askedFiles = false;
    // File sharing lives in the main process; it talks to the room through this connection.
    const offSend = window.crewsync.files.onSend((payload, to) => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({type: 'peer', ...(to ? {to} : {}), payload}));
    });
    const offActivity = window.crewsync.files.onActivity(text => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({type: 'activity', text}));
    });
    let stopped = false;
    const removed = (byName: string | undefined, isClosed = false) => {
      if (stopped) return;
      // The host took this person out: stop reconnecting and forget the room on this laptop.
      stopped = true;
      ws?.close();
      void window.crewsync.leaveRoom().then(() => onRemovedRef.current?.(byName ?? 'The host', isClosed));
    };
    let retry: ReturnType<typeof setTimeout>;
    let key: string | null = null;
    const open = async () => {
      setStatus('connecting');
      key ??= await window.crewsync.memberKey().catch(() => null);
      if (stopped) return;
      ws = new WebSocket(`${room.relay.replace(/^http/, 'ws')}/rooms/${room.roomId}/ws`);
      socket.current = ws;
      ws.onopen = () => {
        askedFiles = false;
        setStatus('connected');
        ws?.send(JSON.stringify({type: 'hello', version: PROTOCOL_VERSION, member: {...identity, system: systemOf(config.platform)}, ...(key ? {key} : {})}));
      };
      ws.onmessage = e => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'removed') {
          removed(stateRef.current?.members.find(m => m.id === msg.by)?.name, msg.closed);
          return;
        }
        // Coming back to a room this person was removed from (or left from another window): same thing.
        if (msg.type === 'error' && /^You left this room/.test(msg.message)) {
          removed(undefined);
          return;
        }
        if (msg.type === 'error' && /^This room was closed/.test(msg.message)) {
          removed(undefined, true);
          return;
        }
        if (msg.type === 'state') {
          stateRef.current = msg.state;
          setState(msg.state);
          // First room state after connecting: ask the others what files they have.
          if (!askedFiles) {
            askedFiles = true;
            window.crewsync.files.connected();
          }
        }
        if (msg.type === 'peer') {
          window.crewsync.files.peer(msg.from, msg.payload);
          for (const l of peerListeners) l(msg.from, msg.payload);
        }
        if (msg.type === 'photo') receivePhoto(msg);
        if (msg.type === 'error') setLastError(msg.message);
        if (msg.type === 'term') {
          if (!terms.has(msg.from)) setSharers(x => (x.includes(msg.from) ? x : [...x, msg.from]));
          terms.push(msg.from, msg.data);
        }
        if (msg.type === 'term_stop') {
          terms.stop(msg.from);
          setSharers(x => x.filter(f => f !== msg.from));
        }
      };
      ws.onclose = ev => {
        if (stopped) return;
        // 4002: the relay closed this connection because the host removed this person. The "removed"
        // message can be lost when the close comes right behind it, so the close itself is enough.
        if (ev.code === 4002) {
          const st = stateRef.current;
          return removed(st?.members.find(m => m.id === st.host)?.name);
        }
        setStatus('offline');
        retry = setTimeout(open, 3000);
      };
    };
    open();
    return () => {
      offSend();
      offActivity();
      stopped = true;
      clearTimeout(retry);
      ws?.close();
    };
  }, [roomKey]);

  const send = useCallback((msg: ClientMessage) => {
    setLastError(null);
    if (socket.current?.readyState !== WebSocket.OPEN) {
      setLastError('Not connected to the room');
      return false;
    }
    // The last check for everything that goes out, also what an AI wrote: never a value from the .env file.
    const text = JSON.stringify(msg);
    if (window.crewsync.isProjectSecret(text)) {
      setLastError('Not sent: it contains a value from your .env file');
      return false;
    }
    socket.current.send(text);
    return true;
  }, []);

  return {state, status, send, lastError, terms, sharers, peers};
}
