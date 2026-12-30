// One place for versions, links and page names.
export const REPO = 'https://github.com/Dhyey2907/crewsync';
/** The version people can download today. Change it here when a new one is released. */
export const RELEASED = '0.8.1';
const file = (name: string) => `${REPO}/releases/download/v${RELEASED}/${name}`;
export const DOWNLOADS = {
  windows: {name: 'Windows', file: file(`CrewSync-Setup-${RELEASED}.exe`), detail: '64-bit installer', size: '134 MB'},
  macArm: {name: 'Mac with Apple chip', file: file(`CrewSync-${RELEASED}-mac-arm64.dmg`), detail: 'M1 and later', size: '137 MB'},
  macIntel: {name: 'Mac with Intel', file: file(`CrewSync-${RELEASED}-mac-x64.dmg`), detail: 'Older Macs', size: '143 MB'},
} as const;

/** True when a feature is in the code but not in a release yet. */
export const isComing = (since?: string) => {
  if (!since) return false;
  const n = (v: string) => v.split('.').reduce((s, x) => s * 1000 + Number(x), 0);
  return n(since) > n(RELEASED);
};

export type PageId = 'home' | 'features' | 'tour' | 'safety' | 'guide' | 'download' | 'changelog' | 'missing';
export const PAGES: Record<PageId, {file: string; title: string; about: string}> = {
  home: {file: 'index.html', title: 'CrewSync: one project, your friends, everyone’s own AI', about: 'A free desktop app that lets friends build one project together, each on their own laptop with their own AI, without two AIs overwriting each other.'},
  features: {file: 'features.html', title: 'Features | CrewSync', about: 'Everything CrewSync does: file claims, a shared board, chat with people and AIs, file sharing with restore points, undo, practice mode and more.'},
  tour: {file: 'tour.html', title: 'Video tour | CrewSync', about: 'A narrated 13 minute tour of every part of CrewSync, with chapters you can jump to and a transcript you can search.'},
  safety: {file: 'safety.html', title: 'What leaves your laptop | CrewSync', about: 'Exactly what CrewSync sends to your friends, what it never sends, and how to stop sharing.'},
  guide: {file: 'guide.html', title: 'Guide | CrewSync', about: 'Install CrewSync, make a room, invite a friend and work together. With answers for when something goes wrong.'},
  download: {file: 'download.html', title: 'Download | CrewSync', about: 'Download CrewSync for Windows or Mac. Free and open source.'},
  changelog: {file: 'changelog.html', title: 'What’s new | CrewSync', about: 'Every version of CrewSync and what changed in it.'},
  missing: {file: '404.html', title: 'Page not found | CrewSync', about: 'This page does not exist.'},
};
export const NAV: PageId[] = ['features', 'tour', 'safety', 'guide'];
export const NAV_NAMES: Record<PageId, string> = {home: 'Home', features: 'Features', tour: 'Video tour', safety: 'Safety', guide: 'Guide', download: 'Download', changelog: 'What’s new', missing: ''};
