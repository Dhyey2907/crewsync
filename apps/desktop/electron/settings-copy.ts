// A copy of this laptop's settings in one file, to keep or take to another laptop. Never a name, a room, a key
// or a folder: only switches and choices.
import {cleanSettings, type LaptopSettings} from './laptop-settings';

/** What belongs to this laptop or this moment, not to how someone likes CrewSync. */
const NOT_COPIED = ['projectsFolder', 'seenVersion', 'tour'] as const;
/** Choices the window keeps for itself. */
const PREF = /^crewsync\.(aiAlerts|notices|pictures|fileFaces|speech-language|browser|chat\.[a-zA-Z]{1,30}|tracking\.[a-zA-Z]{1,30})$/;

export type SettingsFound = {ok: true; settings: Partial<LaptopSettings>; prefs: Record<string, string>; changes: number} | {ok: false; error: string};

export function cleanPrefs(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => PREF.test(e[0]) && typeof e[1] === 'string' && e[1].length <= 40));
}

export function settingsCopy(s: LaptopSettings, prefs: unknown, version: string): string {
  const settings: Record<string, unknown> = {...s};
  for (const k of NOT_COPIED) delete settings[k];
  return `${JSON.stringify({crewsync: 'settings', version, settings, prefs: cleanPrefs(prefs)}, null, 2)}\n`;
}

export function settingsFromCopy(text: string, now: LaptopSettings): SettingsFound {
  let raw: {crewsync?: unknown; settings?: unknown; prefs?: unknown} | null = null;
  try {
    raw = JSON.parse(text.replace(/^\ufeff/, ''));
  } catch {
    // said below
  }
  if (!raw || typeof raw !== 'object' || raw.crewsync !== 'settings') return {ok: false, error: 'That is not a CrewSync settings file'};
  const settings = cleanSettings(raw.settings);
  for (const k of NOT_COPIED) delete settings[k];
  return {ok: true, settings, prefs: cleanPrefs(raw.prefs), changes: Object.entries(settings).filter(([k, v]) => now[k as keyof LaptopSettings] !== v).length};
}
