// How a project wants its code laid out, from its own .prettierrc. Only plain JSON choices are read: a project can
// not name a plugin or a script that would then run in CrewSync.
const CHOICES: Record<string, (v: unknown) => boolean> = {
  printWidth: v => Number.isInteger(v) && (v as number) >= 20 && (v as number) <= 400,
  tabWidth: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 16,
  ...Object.fromEntries(['useTabs', 'semi', 'singleQuote', 'jsxSingleQuote', 'bracketSpacing', 'bracketSameLine', 'singleAttributePerLine', 'vueIndentScriptAndStyle', 'experimentalTernaries'].map(k => [k, (v: unknown) => typeof v === 'boolean'])),
  quoteProps: v => ['as-needed', 'consistent', 'preserve'].includes(v as string),
  trailingComma: v => ['all', 'es5', 'none'].includes(v as string),
  arrowParens: v => ['always', 'avoid'].includes(v as string),
  proseWrap: v => ['always', 'never', 'preserve'].includes(v as string),
  htmlWhitespaceSensitivity: v => ['css', 'strict', 'ignore'].includes(v as string),
  objectWrap: v => ['preserve', 'collapse'].includes(v as string),
};
export type TidyOptions = Record<string, string | number | boolean>;

function parse(text: string | null): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text ?? '') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The nearest settings on the way from the file up to the project folder. */
export function tidyOptions(path: string, read: (path: string) => string | null): TidyOptions {
  const parts = path.split('/').slice(0, -1);
  for (let i = parts.length; i >= 0; i--) {
    const at = (f: string) => parse(read([...parts.slice(0, i), f].join('/')));
    const own = at('.prettierrc') ?? at('.prettierrc.json') ?? (at('package.json')?.prettier as Record<string, unknown> | undefined);
    if (own && typeof own === 'object') return Object.fromEntries(Object.entries(own).filter(([k, v]) => Object.hasOwn(CHOICES, k) && CHOICES[k](v))) as TidyOptions;
  }
  return {};
}
