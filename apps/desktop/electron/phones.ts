// Connecting this person's phone: the switch, one-time codes, and disconnecting. The key that proves it
// is really this copy of CrewSync asking stays in the CrewSync folder of this laptop.
import type {IpcMain} from 'electron';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {phoneLink, type PhoneInfo} from '@crewsync/shared';

export type PhonesView = {ok: boolean; error?: string; on?: boolean; phones?: PhoneInfo[]};
export type PhoneCode = {ok: boolean; error?: string; code?: string; expiresAt?: number; link?: string};
export type PhoneAction = 'on' | 'off' | 'list' | 'code' | 'disconnect';

type RelayCall = (relay: string, path: string, body: unknown) => Promise<{ok: boolean; error?: string; data?: Record<string, unknown>}>;

/** This laptop's phone key for a room, made the first time it is needed. */
export function phoneKey(home: string, roomId: string): string {
  const file = join(home, 'phone-keys.json');
  let keys: Record<string, string> = {};
  try {
    if (existsSync(file)) keys = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  } catch {
    // unreadable: start again
  }
  if (!Object.hasOwn(keys, roomId) || !/^[0-9a-f]{64}$/.test(keys[roomId])) {
    keys[roomId] = randomBytes(32).toString('hex');
    mkdirSync(home, {recursive: true});
    writeFileSync(file, JSON.stringify(keys, null, 2), {mode: 0o600});
  }
  return keys[roomId];
}

export function registerPhones(o: {ipc: IpcMain; home: string; room: () => {relay: string; roomId: string} | null; me: () => {id: string} | null; relayCall: RelayCall}) {
  o.ipc.handle('crewsync:phones', async (_e, action: PhoneAction, id?: string): Promise<PhonesView & PhoneCode> => {
    const room = o.room();
    const me = o.me();
    if (!room || !me) return {ok: false, error: 'Not in a room'};
    const r = await o.relayCall(room.relay, `/rooms/${room.roomId}/phones`, {memberId: me.id, key: phoneKey(o.home, room.roomId), do: action, ...(id ? {id} : {})});
    if (!r.ok) return {ok: false, error: r.error === 'not found' ? "This room's relay is older and can't connect phones yet." : r.error};
    const d = r.data as {on?: boolean; phones?: PhoneInfo[]; code?: string; expiresAt?: number};
    return {ok: true, ...d, ...(d.code ? {link: phoneLink(room.relay, d.code)} : {})};
  });
}
