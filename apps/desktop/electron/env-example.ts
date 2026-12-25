// Makes .env.example: the names of the settings an app needs, so a friend knows what to fill in. Only names ever
// leave this file. The values in .env are not kept, shown or sent.

/** Set by the system or the build tool, not by a person. */
const GIVEN = new Set(['NODE_ENV', 'PATH', 'HOME', 'USER', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'SHELL', 'LANG', 'PWD', 'CI', 'TERM', 'MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL', 'NODE_OPTIONS', 'NO_COLOR', 'FORCE_COLOR']);
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

/** The names in a .env file, also those of a value that runs over several lines. */
export function namesInEnv(text: string): string[] {
  const out: string[] = [];
  let open: string | null = null; // inside a quoted value
  for (const line of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    if (open) {
      if (line.includes(open)) open = null;
      continue;
    }
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]{0,99})\s*=\s*(.*)$/);
    if (!m) continue;
    out.push(m[1]);
    const q = m[2][0];
    if ((q === '"' || q === "'" || q === '`') && !m[2].slice(1).includes(q)) open = q;
  }
  return out;
}

export const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|go|php)$/i;

/** The names code asks for. */
export function namesInCode(text: string): string[] {
  const out: string[] = [];
  for (const re of [
    /\b(?:process|import\.meta|Bun)\.env(?:\.|\?\.)([A-Za-z_]\w*)/g,
    /\b(?:process|import\.meta|Bun)\.env(?:\?\.)?\[\s*["'`]([A-Za-z_]\w*)["'`]\s*\]/g,
    /\bos\.environ(?:\.get\(|\[)\s*["']([A-Za-z_]\w*)["']/g,
    /\b(?:os\.getenv|os\.Getenv|os\.LookupEnv|getenv|Deno\.env\.get)\(\s*["']([A-Za-z_]\w*)["']/g,
    /\bENV(?:\.fetch\(|\[)\s*["']([A-Za-z_]\w*)["']/g,
  ])
    for (const m of text.matchAll(re)) out.push(m[1]);
  for (const m of text.matchAll(/\{([^{}]{1,500})\}\s*=\s*(?:process|import\.meta)\.env\b/g)) for (const part of m[1].split(',')) out.push(part.split(/[:=]/)[0].trim());
  return out.filter(n => NAME.test(n));
}

export type EnvExample = {text: string; added: string[]; had: number};

/** The new .env.example: what was there stays as it is, missing names go under it, each with an empty value. */
export function envExample(names: Iterable<string>, now: string | null): EnvExample {
  const has = new Set(now === null ? [] : [...namesInEnv(now), ...[...now.matchAll(/^\s*#\s*([A-Za-z_]\w*)\s*=/gm)].map(m => m[1])]);
  const added = [...new Set(names)].filter(n => NAME.test(n) && !GIVEN.has(n) && !n.startsWith('npm_') && !has.has(n)).sort();
  const eol = now?.includes('\r\n') ? '\r\n' : '\n';
  const head = now === null ? `# Copy this file to .env and fill in your own values. Never share the .env file itself.${eol}` : now && !/\n$/.test(now) ? now + eol : now;
  return {text: head + added.map(n => `${n}=${eol}`).join(''), added, had: has.size};
}
