// Lines up code with Prettier, on this laptop. The parts for a language are only loaded when they are needed.
import type {Plugin} from 'prettier';

const KINDS: Array<[RegExp, string, () => Promise<unknown[]>]> = [
  [/\.(js|jsx|mjs|cjs)$/i, 'babel', () => Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')])],
  [/\.(ts|tsx|mts|cts)$/i, 'typescript', () => Promise.all([import('prettier/plugins/typescript'), import('prettier/plugins/estree')])],
  [/\.(json|webmanifest)$|(^|\/)\.prettierrc$/i, 'json', () => Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')])],
  [/\.(css|scss|less)$/i, 'css', () => Promise.all([import('prettier/plugins/postcss')])],
  [/\.(html?|vue)$/i, 'html', () => Promise.all([import('prettier/plugins/html'), import('prettier/plugins/postcss'), import('prettier/plugins/babel'), import('prettier/plugins/typescript'), import('prettier/plugins/estree')])],
  [/\.(md|markdown)$/i, 'markdown', () => Promise.all([import('prettier/plugins/markdown')])],
  [/\.ya?ml$/i, 'yaml', () => Promise.all([import('prettier/plugins/yaml')])],
];

export const canTidy = (path: string) => KINDS.some(([re]) => re.test(path)) && !/(^|\/)(package-lock\.json|pnpm-lock\.yaml)$|\.min\.(js|css)$/i.test(path);

/** The code laid out, or why that did not work. The code itself is never run. */
export async function tidy(path: string, text: string, options: Record<string, string | number | boolean>): Promise<{ok: true; text: string} | {ok: false; error: string}> {
  const kind = KINDS.find(([re]) => re.test(path));
  if (!kind) return {ok: false, error: 'CrewSync can not tidy this kind of file'};
  if (text.length > 500_000) return {ok: false, error: 'This file is too big to tidy'};
  const parser = /\.scss$/i.test(path) ? 'scss' : /\.less$/i.test(path) ? 'less' : /\.vue$/i.test(path) ? 'vue' : kind[1];
  try {
    const [{format}, plugins] = await Promise.all([import('prettier/standalone'), kind[2]()]);
    return {ok: true, text: await format(text, {...options, parser, endOfLine: 'lf', plugins: plugins.map(p => (p as {default?: Plugin}).default ?? (p as Plugin))})};
  } catch (e) {
    const at = (e as {loc?: {start?: {line?: number}}}).loc?.start?.line;
    return {ok: false, error: at ? `Not tidied: the code has a mistake on line ${at}` : 'Not tidied: the code has a mistake in it'};
  }
}
