// "Split work": what the person's own AI is asked, and reading its answer. A part can go to a person or to the board.
export type SplitTask = {person: string; task: string; detail: string; role: string; why: string};

export const SPLIT_PARTS = 12;
const ROLES = ['Frontend', 'Backend', 'Tests', 'Design', 'Docs'];

export function splitPrompt(goal: string, about: string): string {
  return (
    'Cut the job below into parts that people in a CrewSync room can do at the same time, and suggest who takes each part. First call the crewsync room_status tool to see who is in the room, ' +
    'their roles, what each is working on, which files are claimed, and the notes. ' +
    `Make as many parts as the job really needs, from 2 to ${SPLIT_PARTS}. Each part is one concrete piece of work with a clear end, in files the other parts do not touch. If a part has to wait for another one, say so in its detail. ` +
    'Spread the parts fairly, prefer people who are online, and go by role and by what they already work on. Someone may get several parts. When nobody fits, use "Anyone" as the person. ' +
    'Answer with only a JSON array, no other text, like ' +
    `[{"person":"<exact name from room_status, or Anyone>","task":"<short title>","detail":"<one to three sentences: what to do and when it is done>","role":"<${ROLES.join(', ')} or empty>","why":"<one short reason for this person>"}].` +
    (about ? `\n\nWhat each AI has finished in this room so far, counted from the board (it may be too little to go by):\n${about}` : '') +
    `\n\nThe job: ${goal}`
  );
}

export function parseSplit(answer: string): SplitTask[] | null {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  try {
    const list = JSON.parse(answer.match(/\[[\s\S]*\]/)?.[0] ?? answer) as unknown;
    if (!Array.isArray(list)) return null;
    const tasks = (list as Array<Record<string, unknown> | null>)
      .map(t => ({person: text(t?.person, 60), task: text(t?.task, 200), detail: text(t?.detail, 1500), role: ROLES.find(r => r.toLowerCase() === text(t?.role, 40).toLowerCase()) ?? '', why: text(t?.why, 300)}))
      .filter(t => t.task.length > 2)
      .slice(0, SPLIT_PARTS);
    return tasks.length ? tasks : null;
  } catch {
    return null;
  }
}
