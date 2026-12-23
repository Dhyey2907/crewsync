// Proof that a message comes from the person it names. Member ids are visible to everyone in a room, so an
// id alone proves nothing. Each laptop also has a key it never shows to the room: the first time an id comes
// with a key, the key is remembered (only its hash), and from then on that id is refused without it.
import {sha256} from './phones';

const KEY = /^[0-9a-f]{64}$/;
export const NOT_YOU =
  "The relay could not confirm that this is you. If you just updated CrewSync, restart your AI so it uses the new version. If it stays, ask the host to remove you and send you a new invite.";

type Storage = {get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void>};

export class MemberKeys {
  private owners: Record<string, string> | null = null;
  constructor(private storage: Storage) {}

  /**
   * Null when `key` may speak for `id`, else what to tell them. An id nobody has a key for yet passes, so rooms
   * and apps from before this keep working; with `claim`, the key given then becomes its key for good.
   * Keys stay after someone leaves, so nobody can come back under their id. Only the host removing them clears it.
   */
  async refuse(id: string, key: string | null | undefined, claim = false): Promise<string | null> {
    this.owners ??= (await this.storage.get<Record<string, string>>('member-keys')) ?? {};
    const hash = key && KEY.test(key) ? await sha256(key) : null;
    const owner = Object.hasOwn(this.owners, id) ? this.owners[id] : null;
    if (owner) return owner === hash ? null : NOT_YOU;
    if (claim && hash) {
      this.owners[id] = hash;
      await this.storage.put('member-keys', this.owners);
    }
    return null;
  }

  /** The host removed them: if they are invited again, the key they bring then counts. */
  async forget(id: string) {
    this.owners ??= (await this.storage.get<Record<string, string>>('member-keys')) ?? {};
    if (!Object.hasOwn(this.owners, id)) return;
    delete this.owners[id];
    await this.storage.put('member-keys', this.owners);
  }
}
