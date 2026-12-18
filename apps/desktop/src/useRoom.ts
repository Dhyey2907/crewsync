// Live room state for the window: one WebSocket to the relay, as this person.
import {useEffect, useState} from 'react';
import {PROTOCOL_VERSION, type RoomState, type ServerMessage} from '@crewsync/shared';
import type {CrewsyncConfig} from '../electron/preload';

export type RoomStatus = 'no-room' | 'paused' | 'connecting' | 'connected' | 'offline';

export function useRoom(config: CrewsyncConfig | null) {
  const [state, setState] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<RoomStatus>('connecting');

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
      ws.onopen = () => {
        setStatus('connected');
        ws?.send(JSON.stringify({type: 'hello', version: PROTOCOL_VERSION, member: identity}));
      };
      ws.onmessage = e => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        if (msg.type === 'state') setState(msg.state);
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

  return {state, status};
}
