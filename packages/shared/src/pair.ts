// Pair mode: one named person types into someone's terminal for a while.
//
// The relay passes these along but proves nothing about who sent them: anyone in the room could send under
// another member's id. So the guest's CrewSync makes a key for each request and signs everything typed, and
// the two people compare a six-digit number first. The number depends on the key and on a random part from
// each side, and the owner's part is fixed (as a hash) before the guest's is known, so someone in between
// can't make the numbers match. All of it is checked on the owner's laptop (apps/desktop/electron/pair.ts).
export type PairMessage =
  /** Guest: "may I type in your terminal?" with the public key for this request. */
  | {kind: 'pair_ask'; ask: string; key: string}
  /** Owner: the hash of my random part. */
  | {kind: 'pair_commit'; ask: string; commit: string}
  /** Guest: my random part. */
  | {kind: 'pair_nonce'; ask: string; nonce: string}
  /** Owner: my random part. Now both can work out the number. */
  | {kind: 'pair_reveal'; ask: string; nonce: string}
  /** Owner: yes, for this long. */
  | {kind: 'pair_yes'; ask: string; ms: number}
  /** Either side: no, or it is over. */
  | {kind: 'pair_end'; ask: string; why: PairEnd}
  /** Guest: typed text, or an empty "still here". Numbered and signed. */
  | {kind: 'pair_type'; ask: string; seq: number; data: string; sig: string};

export const PAIR_ENDS = ['no', 'off', 'busy', 'stopped', 'left', 'time', 'gone', 'terminal'] as const;
export type PairEnd = (typeof PAIR_ENDS)[number];
/** Most text in one message (a paste is cut into several). */
export const PAIR_TYPE_LIMIT = 4000;
export const PAIR_MINUTES = [5, 15, 30] as const;

export function parsePairMessage(raw: unknown): PairMessage | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || typeof m.kind !== 'string' || !m.kind.startsWith('pair_')) return null;
  const b64 = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/=]+$/.test(v);
  if (typeof m.ask !== 'string' || !/^[0-9a-f]{32}$/.test(m.ask)) return null;
  const ask = m.ask;
  switch (m.kind) {
    case 'pair_ask':
      return b64(m.key, 100) ? {kind: 'pair_ask', ask, key: m.key} : null;
    case 'pair_commit':
      return b64(m.commit, 64) ? {kind: 'pair_commit', ask, commit: m.commit} : null;
    case 'pair_nonce':
    case 'pair_reveal':
      return b64(m.nonce, 64) ? {kind: m.kind, ask, nonce: m.nonce} : null;
    case 'pair_yes':
      return typeof m.ms === 'number' && m.ms > 0 && m.ms <= 3600_000 ? {kind: 'pair_yes', ask, ms: m.ms} : null;
    case 'pair_end':
      return (PAIR_ENDS as readonly unknown[]).includes(m.why) ? {kind: 'pair_end', ask, why: m.why as PairEnd} : null;
    case 'pair_type':
      if (typeof m.seq !== 'number' || !Number.isSafeInteger(m.seq) || m.seq < 1) return null;
      if (typeof m.data !== 'string' || m.data.length > PAIR_TYPE_LIMIT || !b64(m.sig, 100)) return null;
      return {kind: 'pair_type', ask, seq: m.seq, data: m.data, sig: m.sig};
    default:
      return null;
  }
}
