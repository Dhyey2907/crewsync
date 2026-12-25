// Lines picked in a terminal, on their way to the chat box.
export const QUOTE_LINES = 20;
/** What goes in the message: who, then the lines, without the empty ones a terminal has around them. */
export function quoteText(who: string, picked: string): string {
  const lines = picked.replace(/\r/g, '').split('\n').map(l => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines.at(-1)) lines.pop();
  if (!lines.length) return '';
  const left = lines.length - QUOTE_LINES;
  const shown = lines.slice(0, QUOTE_LINES).map(l => `> ${l.slice(0, 160)}`);
  if (left > 0) shown.push(`> and ${left} more ${left === 1 ? 'line' : 'lines'}`);
  return `From ${who}'s terminal:\n${shown.join('\n')}\n`;
}

let waiting: string | null = null;
let listener: ((text: string) => void) | null = null;
export function askQuote(who: string, picked: string) {
  const text = quoteText(who, picked);
  if (!text) return;
  if (listener) listener(text);
  else waiting = text;
}
/** The chat takes quotes while it is open, and one that was picked just before. */
export function onQuote(l: (text: string) => void): () => void {
  listener = l;
  if (waiting) (l(waiting), (waiting = null));
  return () => void (listener === l && (listener = null));
}
