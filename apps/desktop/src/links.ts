/** The first web address in a text, without the full stop or the closing bracket of the sentence around it. */
export function firstLink(text: string): string | null {
  let m: string = text.match(/\bhttps?:\/\/[^\s<>"'`]+/i)?.[0] ?? '';
  if (!m) return null;
  for (;;) {
    const cut: string = m.replace(/[.,;:!?\]}]+$/, '');
    const next: string = cut.endsWith(')') && cut.split(')').length > cut.split('(').length ? cut.slice(0, -1) : cut;
    if (next === m) break;
    m = next;
  }
  try {
    return new URL(m).href;
  } catch {
    return null;
  }
}
