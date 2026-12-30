// The real CrewSync window, running in a web page. Before it starts, everything it would reach outside of its
// window is replaced: the bridge to the laptop, the connection to the room, storage, microphone and camera.
import {PROTOCOL_VERSION} from '@crewsync/shared';
import {bridge} from './bridge';
import {BEN, benArrives, presence, PretendSocket, setTheScene, state, toAna} from './room';

const kept = new Map<string, string>();
const memory: Storage = {
  get length() {
    return kept.size;
  },
  key: i => [...kept.keys()][i] ?? null,
  getItem: k => kept.get(k) ?? null,
  setItem: (k, v) => void kept.set(k, String(v)),
  removeItem: k => void kept.delete(k),
  clear: () => kept.clear(),
};
for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, {value: memory, configurable: true});
const refuse = () => Promise.reject(new DOMException('The preview has no microphone, camera or screen', 'NotAllowedError'));
Object.defineProperty(navigator, 'mediaDevices', {value: {getUserMedia: refuse, getDisplayMedia: refuse, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {}}, configurable: true});
Object.assign(window, {crewsync: bridge, WebSocket: PretendSocket, open: () => null});

// The app follows the computer's light or dark setting, which it can change itself. A page can't, so this
// answers for it.
const system = matchMedia('(prefers-color-scheme: dark)');
const ask = window.matchMedia.bind(window);
const asked = new Set<EventTarget>();
let isDark = true;
window.matchMedia = query => {
  if (!query.includes('prefers-color-scheme')) return ask(query);
  const list = new EventTarget();
  asked.add(list);
  return Object.defineProperties(list, {matches: {get: () => isDark === query.includes('dark')}, media: {value: query}}) as MediaQueryList;
};
function paint(mode: 'dark' | 'light' | 'system') {
  isDark = mode === 'system' ? system.matches : mode === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  document.documentElement.style.setProperty('color-scheme', isDark ? 'dark' : 'light', 'important');
  for (const l of asked) l.dispatchEvent(new Event('change'));
}
bridge.laptop.onChanged(s => paint(s.mode));
system.addEventListener('change', () => void bridge.laptop.get().then(s => paint(s.mode)));
paint('dark');

const tell = (message: object) => parent !== window && parent.postMessage({crewsync: message}, location.origin === 'null' ? '*' : location.origin);
presence.on((who, tags) => tell({who, tags}));

/** On a phone the app's list at the left is a menu that closes once something is picked. */
function phoneMenu() {
  const button = document.getElementById('menu')!;
  const show = (on: boolean) => {
    document.documentElement.classList.toggle('menu', on);
    button.setAttribute('aria-expanded', String(on));
    button.textContent = on ? 'Close' : 'Menu';
  };
  button.addEventListener('click', () => show(!document.documentElement.classList.contains('menu')));
  addEventListener('keydown', e => e.key === 'Escape' && show(false));
  document.addEventListener(
    'click',
    e => {
      const list = document.querySelector('[role=main]')?.parentElement?.firstElementChild;
      const row = (e.target as Element).closest<HTMLElement>('button, a');
      if (!document.documentElement.classList.contains('menu') || !row || !list?.contains(row)) return;
      const name = row.innerText.trim();
      if (name.startsWith('More') || row.hasAttribute('aria-haspopup') || row.hasAttribute('aria-expanded')) return;
      const tools = [...list.querySelectorAll('*')].find(x => !x.children.length && x.textContent === 'Tools');
      const isTool = !!tools && !/settings$/.test(name) && !!(tools.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
      const pane = document.querySelector<HTMLElement>('[role=main] ~ div:not([role=separator])');
      const isOpen = !!pane && getComputedStyle(pane).display !== 'none';
      // A side panel would lie over the page that was picked.
      if (isOpen && !isTool) pane.querySelector<HTMLElement>('button[aria-label^="Close"]')?.click();
      show(false);
    },
    true,
  );
}

if (parent === window) {
  document.documentElement.classList.add('alone');
  document.getElementById('again')?.addEventListener('click', () => location.reload());
  const note = document.getElementById('note')!;
  new ResizeObserver(() => document.documentElement.style.setProperty('--strip', `${note.offsetHeight}px`)).observe(note);
  phoneMenu();
} else {
  // Inside the site's page, the app may only take the keyboard after someone has clicked in it.
  const focus = HTMLElement.prototype.focus;
  let isUsed = false;
  addEventListener('pointerdown', () => (isUsed = true), {capture: true, once: true});
  addEventListener('keydown', () => (isUsed = true), {capture: true, once: true});
  HTMLElement.prototype.focus = function (o) {
    if (isUsed) focus.call(this, o);
  };
}
addEventListener('message', e => {
  if (e.source !== parent || typeof e.data?.open !== 'string') return;
  const page = e.data.open as string;
  const row = [...document.querySelectorAll<HTMLElement>('#root button, #root a')].find(b => b.offsetParent && (b.innerText.trim() === page || b.getAttribute('aria-label') === page || b.innerText.trim().startsWith(`${page}\n`)));
  if (row && row.getAttribute('aria-pressed') !== 'true' && !row.getAttribute('aria-current')) row.click();
});

setTheScene(PROTOCOL_VERSION);
await import('../../apps/desktop/src/main');
tell({ready: true});

setTimeout(() => {
  if (state().members.some(m => m.id === BEN && m.hasLeft)) return;
  benArrives(PROTOCOL_VERSION);
  // Ben shares a terminal, so there is something to watch.
  const lines = ['\x1b[2m> Bigger headings on the first page\x1b[22m', '', '\x1b[32m•\x1b[39m Read public/style.css', '  9 lines', '\x1b[32m•\x1b[39m Edit public/style.css', '\x1b[32m  + h1 { font-size: 56px; }\x1b[39m', '', 'Looking at it on a small screen next'];
  toAna({type: 'term', from: BEN, data: `\x1b[8;24;80t${lines.join('\r\n')}`} as never);
}, 2200);
