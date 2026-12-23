// Relay rules for photos and statuses. Photos are kept beside the room state, not in it, and are only
// sent to someone in the room who asks.
import {looksSecret, PHOTO_LIMIT, photoProblem, type Member, type ProfileMessage, type RoomState, type ServerMessage} from '@crewsync/shared';

export class Photos {
  private data = new Map<string, string>();
  /** Members whose photo changed since the last save. */
  private changed = new Set<string>();

  load(saved: Iterable<[string, string]>) {
    this.data = new Map(saved);
  }
  get(id: string) {
    return this.data.get(id);
  }
  get size() {
    return this.data.size;
  }
  set(id: string, data: string | null) {
    if (data === null && !this.data.has(id)) return;
    if (data === null) this.data.delete(id);
    else this.data.set(id, data);
    this.changed.add(id);
  }
  /** What to write away: member id and photo, or null for one that is gone. */
  takeChanges(): Array<[string, string | null]> {
    const out = [...this.changed].map(id => [id, this.data.get(id) ?? null] as [string, string | null]);
    this.changed.clear();
    return out;
  }
}

export function handleProfile(state: RoomState, photos: Photos, me: Member, msg: ProfileMessage, id: string): {error: string} | {reply?: ServerMessage; changed: boolean} {
  switch (msg.type) {
    case 'set_status': {
      const secret = msg.text ? looksSecret(msg.text) : null;
      if (secret) return {error: `Status not shared: it looks like it contains ${secret}.`};
      if (msg.text) me.status = msg.text;
      else delete me.status;
      return {changed: true};
    }
    case 'set_photo': {
      if (msg.data === null) {
        photos.set(me.id, null);
        delete me.photo;
        return {changed: true};
      }
      const problem = photoProblem(msg.data);
      if (problem) return {error: `Photo not shared: ${problem}.`};
      if (!photos.get(me.id) && photos.size >= PHOTO_LIMIT) return {error: 'Photo not shared: this room has no space for more photos.'};
      photos.set(me.id, msg.data);
      me.photo = id;
      return {changed: true};
    }
    case 'get_photo': {
      const data = photos.get(msg.member);
      const photo = state.members.find(m => m.id === msg.member)?.photo;
      return {changed: false, ...(data && photo ? {reply: {type: 'photo', member: msg.member, photo, data}} : {})};
    }
  }
}
