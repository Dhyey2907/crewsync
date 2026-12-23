// Blanks out secrets before command output or a bug snapshot leaves this laptop: what looks like a key,
// the values in this project's .env files, and environment values whose name says they are secret.
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {redactSecrets} from '@crewsync/shared';

const SECRET_NAME = /KEY|TOKEN|SECRET|PASS|PWD|AUTH|CREDENTIAL|DATABASE_URL|CONNECTION|DSN/i;
const ORDINARY = /^(true|false|\d{1,6}|development|production|localhost|https?:\/\/(localhost|127\.0\.0\.1)[^@]*)$/i;

export function secretValues(project: string, env: Record<string, string | undefined>): string[] {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(env)) if (v && v.length >= 8 && SECRET_NAME.test(k)) out.add(v);
  let names: string[] = [];
  try {
    names = readdirSync(project).filter(n => /^\.env(\..*)?$/i.test(n));
  } catch {
    // no project folder: nothing to read
  }
  for (const n of names) {
    try {
      const file = join(project, n);
      if (statSync(file).size > 200_000) continue;
      for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/);
        if (!m) continue;
        const q = m[2].match(/^(['"`])(.*?)\1/);
        const v = q ? q[2] : m[2].replace(/\s+#.*$/, '').trim();
        if (v.length >= (SECRET_NAME.test(m[1]) ? 4 : 8) && !ORDINARY.test(v)) out.add(v);
      }
    } catch {
      // unreadable: the pattern checks still apply
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

export function safeText(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) out = out.split(s).join('[hidden]');
  // Your Windows user name is nobody else's business either.
  const home = homedir();
  for (const h of [home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')]) out = out.split(h).join('~');
  return redactSecrets(out);
}

// eslint-disable-next-line no-control-regex
export const plainText = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[=>()][0-9A-Za-z]?/g, '').replace(/\r\n/g, '\n').replace(/^.*\r(?!$)/gm, '').replace(/\r/g, '');
