// The check behind every box whose text goes to the crew: what looks like a key by itself, and any value from
// this project's own .env file. The values stay in the main process; it only answers yes or no.
import {looksLikeBareKey, looksSecret as looksSecretByShape} from '@crewsync/shared';

let last = {text: '', at: 0, found: null as string | null};

export function looksSecret(text: string): string | null {
  if (!text.trim()) return null;
  if (last.text === text && Date.now() - last.at < 2000) return last.found; // a box asks on every render
  const found = looksSecretByShape(text) ?? (window.crewsync.isProjectSecret(text) ? 'a value from your .env file' : looksLikeBareKey(text) ? 'a key' : null);
  last = {text, at: Date.now(), found};
  return found;
}
