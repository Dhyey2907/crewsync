export const BRAIN_MARK: string;
export const BRAIN_LIMIT: number;
export function brainText(
  notes: Array<{kind: string; text: string; by: string; at: number}> | undefined,
  members: Array<{id: string; name: string}> | undefined,
): string;
