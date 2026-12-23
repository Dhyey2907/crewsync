/** The task someone just finished, from the room's log line, or null if the line says something else. */
export function finishedTask(text: string, previousTask: string | null | undefined): string | null {
  const board = text.match(/^finished: (.+)$/s);
  if (board) return board[1];
  const report = text.match(/^handed "Report: (.+)" to /is);
  if (report) return report[1];
  return text === 'finished their task' ? (previousTask ?? 'their task') : null;
}
