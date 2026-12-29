// Telling a real key or password apart from code that only talks about one, and finding the values of a
// project's own .env file in text that is about to be shared. No file access here: callers pass the text in.

/** Names that say a secret follows: also inside longer ones, such as DB_PASSWORD or $env:API_KEY. */
export const SECRET_NAME = '(?:password|passwd|passphrase|pwd|secret|(?<![a-z])pass|api[_-]?key|access[_-]?key|private[_-]?key|token)';

const SECRET_WORD = new RegExp(SECRET_NAME, 'i');
/** Where settings and form fields come from in code. A dotted value from anywhere else may be a password with dots. */
const ROOTS = 'process|import\\.meta|Deno|Bun|os|env|this|self|props|config|options|opts|settings|params|args|req|request|res|response|body|data|state|ctx|context|user|session|event|form|input|credentials';
const NAME = '[A-Za-z_$][\\w$]*';
const END = '(?=\\s*(?:$|[;,)}\\]|&?]))';

const TYPE = new RegExp(`^(?:string|number|boolean|undefined|unknown|null)(?:\\[\\])?${END}`);
const REFERENCE = /^["'`]?(?:\$\{\{?\s*[A-Za-z_][\w.]*\s*\}?\}|\$\([^)\n]*\)|\$[A-Z][A-Z0-9_]*)["'`]?(?=\s|[;,)}\]]|$)/;
const PLACEHOLDER = /^(["'`]?)(?:<[^>\n]{1,60}>|your[-_ ][a-z][a-z_ -]*|\*{6,}|\.{6,})\1(?=\s*(?:$|[;,)}\]#]))/i;
const CALL = new RegExp(`^(?:await\\s+|new\\s+)?${NAME}(?:\\??\\.${NAME})*\\(`);
const MEMBER = new RegExp(`^(?:await\\s+)?(?:${ROOTS})(?:(?:\\?\\.|\\.)${NAME}|\\[["'][A-Za-z_]\\w*["']\\])+${END}`);
const VARIABLE = new RegExp(`^(${NAME})\\s*[;,)}]`);

/** A piece of quoted text in code that names something instead of being a secret itself: 'token', "API_KEY", 'utf8'. */
const isLabel = (s: string) => s.length < 6 || /^[A-Z][A-Z_]*$/.test(s) || (/^[A-Za-z_.:-]+$/.test(s) && SECRET_WORD.test(s));

/** Whether what follows "apiKey =" is code that fetches the value, not the value. In doubt: no. */
function isCode(name: string, line: string): boolean {
  if (TYPE.test(line) || REFERENCE.test(line) || PLACEHOLDER.test(line)) return true;
  const word = line.match(VARIABLE)?.[1];
  // "apiKey: apiKey," and "password: userPassword," hand a variable on. "Password=mypassword;" may be a real one.
  const isVariable = !!word && /^[A-Za-z_$]+$/.test(word) && (word === name || /[a-z](?:Password|Passphrase|Secret|Token|ApiKey|AccessKey|PrivateKey|Key)$/.test(word));
  if (!isVariable && !CALL.test(line) && !MEMBER.test(line)) return false;
  // A real key can still sit further on: process.env.KEY || "the-real-key".
  for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)(?:\1|$)/g)) if (!isLabel(m[2])) return false;
  return true;
}

const ASSIGNED = new RegExp(`([\\w$-]*${SECRET_NAME})["'\`]?\\s*(?:=>|:=|[:=])(\\s*)(?=\\S{6})`, 'gi');

/** Whether a name such as "password" or "apiKey" is followed by what may be the real thing. */
export function hasNamedSecret(text: string): boolean {
  for (const m of text.matchAll(ASSIGNED)) {
    const from = m.index + m[0].length;
    const end = text.indexOf('\n', from);
    const line = text.slice(from, end < 0 ? undefined : end).replace(/\r$/, '');
    // An empty setting: "API_KEY=" with the next setting, or a comment, on the line below.
    if (m[2].includes('\n') && /^(?:#|(?:export\s+)?[A-Za-z_]\w*\s*=(?!=))/.test(line)) continue;
    if (!isCode(m[1], line)) return true;
  }
  return false;
}

/** The values in a .env file that must never be sent anywhere: keys, tokens, passwords and long random text. */
export function envSecrets(env: string): string[] {
  const out = new Set<string>();
  for (const m of env.replace(/^\ufeff/, '').matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*(?:"([^"]*)"|'([^']*)'|`([^`]*)`|([^\r\n]*))/gm)) {
    const value = (m[2] ?? m[3] ?? m[4] ?? (m[5] ?? '').replace(/\s+#.*$/, '')).trim();
    if (value.length < 8 || PLACEHOLDER.test(value) || REFERENCE.test(value)) continue;
    const hasLogin = /:\/\/[^\s/:@]*:[^\s/@]+@/.test(value);
    if (!hasLogin && /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) continue;
    const isNamed = SECRET_WORD.test(m[1]) || /(?:^|_)KEY$/i.test(m[1]);
    const isRandom = value.length >= 20 && /^[\w+=~.-]+$/.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value);
    if (hasLogin || isNamed || isRandom) out.add(value);
  }
  return [...out];
}

/** Whether the text holds one of those values, also when it went through JSON. */
export const holdsSecret = (text: string, secrets: string[]) => secrets.some(s => text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1)));

/**
 * A key pasted into a message without its name. Only for messages people and AIs write: files are full of long
 * ids and checksums. Git commits (40) and SHA-256 sums (64) are not keys, so plain hex counts only at 32.
 */
export function looksLikeBareKey(text: string): boolean {
  for (const m of text.matchAll(/(?<![\w/.:#@=&?%+-])[A-Za-z0-9_-]{24,200}(?![\w/:@=&%+-]|\.\w)/g)) {
    const w = m[0];
    if (/^[0-9a-f]+$/i.test(w)) {
      if (w.length === 32 && /\d/.test(w) && /[a-f]/i.test(w)) return true;
      continue;
    }
    const digits = w.replace(/\D/g, '').length;
    // Mixed small and capital letters with digits all through it, and not words joined by dashes.
    if (digits >= 3 && /[a-z]/.test(w) && /[A-Z]/.test(w) && w.split(/[-_]/).some(p => p.length >= 16 && /\d/.test(p))) return true;
  }
  return false;
}
