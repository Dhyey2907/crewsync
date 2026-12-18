// Live room state for the window: one WebSocket to the relay, as this person.
import {useCallback, useEffect, useRef, useState} from 'react';
import {PROTOCOL_VERSION, type ClientMessage, type RoomState, type ServerMessage} from '@crewsync/shared';
import type {CrewsyncConfig} from '../electron/preload';

export type RoomStatus = 'no-room' | 'paused' | 'connecting' | 'connected' | 'offline';

export function useRoom(config: CrewsyncConfig | null) {
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [lastError, setLastError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!config) return;
    const {room, identity} = config;
    if (!room || !identity) return setStatus('no-room');
    if (room.sharing === false) return setStatus('paused');
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      setStatus('connecting');
      ws = new WebSocket(`${room.relay.replace(/^http/, 'ws')}/rooms/${room.roomId}/ws`);
      socket.current = ws;
      ws.onopen = () => {
        setStatus('connected');
        ws?.send(JSON.stringify({type: 'hello', version: PROTOCOL_VERSION, member: identity}));
      };
      ws.onmessage = e => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'state') setState(msg.state);
        if (msg.type === 'error') setLastError(msg.message);
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus('offline');
        retry = setTimeout(open, 3000);
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(retry);
      ws?.close();
    };
  }, [config]);

  const send = useCallback((msg: ClientMessage) => {
    setLastError(null);
    if (socket.current?.readyState !== WebSocket.OPEN) {
      setLastError('Not connected to the room');
      return false;
    }
    socket.current.send(JSON.stringify(msg));
    return true;
  }, []);

  return {state, status, send, lastError};
}
