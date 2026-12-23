// Keeping a teammate's shared terminal, to scroll back through later.
//
// The relay never stores terminal output, and that stays so: the recording is made on the laptop that
// watches. The two laptops agree on it first, with messages the relay only passes along:
//   the watcher asks (or says it stopped), and the person whose terminal it is answers.
// No answer means no: a CrewSync that doesn't know these messages is never recorded.
export type ReplayMessage =
  | {kind: 'replay'; state: 'ask' | 'on' | 'off'}
  | {kind: 'replay_answer'; allow: boolean};

/** Reads one of these from a room message; what others send is never trusted to have the right shape. */
export function parseReplayMessage(raw: unknown): ReplayMessage | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') return null;
  if (m.kind === 'replay' && (m.state === 'ask' || m.state === 'on' || m.state === 'off')) return {kind: 'replay', state: m.state};
  if (m.kind === 'replay_answer' && typeof m.allow === 'boolean') return {kind: 'replay_answer', allow: m.allow};
  return null;
}

/** One recording: about 2 MB, then a new part starts. All of them together: 60 MB, then the oldest go. */
export const REPLAY_PART_LIMIT = 2_000_000;
export const REPLAY_TOTAL_LIMIT = 60_000_000;
