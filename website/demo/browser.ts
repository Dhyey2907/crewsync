// The preview's Browser tab: the pretend project's own page in a closed-off frame, placed where the app asks.
import type {BrowserState, NewMark} from '../../apps/desktop/electron/browser';
import type {Speed} from '../../apps/desktop/electron/browser';
import {APP_URL, changed, PORT, runApp} from './project';
import {isServerUp, serverChanged} from './terminal';
import {signal, wait} from './wire';

export const onState = signal<[BrowserState]>();
export const onMark = signal<[NewMark]>();
export const onText = signal<[{old: string; text: string; page: string; tag: string}]>();

let now: BrowserState = {url: null, title: '', loading: false, error: null, canGoBack: false, picking: false, devices: false, speed: 'normal', editing: false, sharedFrom: null};
export const state = () => now;
function set(change: Partial<BrowserState>) {
  now = {...now, ...change};
  onState.emit(now);
}

const frame = document.createElement('iframe');
frame.id = 'trip';
frame.title = 'The trip planner, running in the preview';
frame.setAttribute('sandbox', 'allow-scripts');
frame.hidden = true;
document.body.append(frame);
let isCovered = false;
let isPlaced = false;
const show = () => (frame.hidden = isCovered || !isPlaced || !now.url || !!now.error);

/** Inside the page: point at something, or change its words. It can only send messages out. */
const HELPER = `<script>(() => {
  let mode = '', was = null, old = '';
  const selector = e => e.id ? '#' + e.id : e.tagName.toLowerCase();
  addEventListener('message', e => { mode = e.data.mode ?? mode; document.documentElement.style.cursor = mode ? 'crosshair' : ''; });
  addEventListener('click', e => {
    if (!mode) return;
    e.preventDefault(); e.stopPropagation();
    const t = e.target;
    if (mode === 'pick') parent.postMessage({trip: 'mark', selector: selector(t), tag: t.tagName.toLowerCase(), text: (t.textContent ?? '').trim().slice(0, 80)}, '*');
    if (mode === 'edit' && !t.children.length) { was = t; old = t.textContent; t.contentEditable = 'plaintext-only'; t.focus(); }
  }, true);
  addEventListener('focusout', () => {
    if (!was) return;
    const t = was; was = null; t.contentEditable = 'false';
    if (t.textContent !== old) parent.postMessage({trip: 'text', old, text: t.textContent, tag: t.tagName.toLowerCase()}, '*');
  });
  addEventListener('keydown', e => { if (was && e.key === 'Enter') { e.preventDefault(); was.blur(); } });
})();</script>`;

const mode = (m: '' | 'pick' | 'edit') => frame.contentWindow?.postMessage({mode: m}, '*');
addEventListener('message', e => {
  if (e.source !== frame.contentWindow || !e.data?.trip) return;
  const d = e.data as {trip: string; selector: string; tag: string; text: string; old: string};
  if (d.trip === 'mark') {
    set({picking: false});
    mode('');
    onMark.emit({page: APP_URL, selector: String(d.selector), tag: String(d.tag), text: String(d.text), picture: ''} as unknown as NewMark);
  }
  if (d.trip === 'text') onText.emit({old: String(d.old), text: String(d.text), page: APP_URL, tag: String(d.tag)});
});

function load() {
  frame.srcdoc = runApp() + HELPER;
}
changed.on(path => {
  if (now.url && !now.error && path.startsWith('public/')) load();
  // Like the real one: the server only reads src again when it starts, so the preview starts it for them.
  if (now.url && !now.error && path.startsWith('src/')) load();
});
serverChanged.on(isUp => {
  if (now.url && !isUp) set({error: 'The app stopped answering. Start the dev server again.'});
  if (now.url && isUp) void go(now.url);
  show();
});

export async function go(address: string): Promise<{ok: boolean; error?: string}> {
  const url = address.includes('://') ? address : `http://${address}`;
  if (!url.startsWith(`http://localhost:${PORT}`)) {
    const error = `The preview's browser only opens the trip planner, at ${APP_URL}`;
    set({url, title: '', loading: false, error});
    show();
    return {ok: false, error};
  }
  set({url: APP_URL, loading: true, error: null});
  await wait(350);
  if (!isServerUp) {
    set({loading: false, title: '', error: 'Nothing answers there yet. Start the dev server first.'});
    show();
    return {ok: false, error: 'Nothing answers there yet'};
  }
  load();
  set({loading: false, title: 'Trip planner', error: null});
  show();
  return {ok: true};
}

export const browser = {
  state: async () => now,
  go,
  close: async () => {
    set({url: null, title: '', error: null});
    show();
  },
  nav: (what: 'back' | 'reload') => void (what === 'reload' && now.url && go(now.url)),
  place: (rect: {x: number; y: number; width: number; height: number} | null) => {
    isPlaced = !!rect;
    if (rect) Object.assign(frame.style, {left: `${rect.x}px`, top: `${rect.y}px`, width: `${now.devices ? Math.min(390, rect.width) : rect.width}px`, height: `${rect.height}px`});
    show();
  },
  cover: async (isOn: boolean) => {
    isCovered = isOn;
    show();
    return null;
  },
  pick: (isOn: boolean) => {
    set({picking: isOn, editing: false});
    mode(isOn ? 'pick' : '');
  },
  devices: (isOn: boolean) => set({devices: isOn}),
  pins: () => {},
  onState: onState.on,
  onMark: onMark.on,
  onBlocked: signal<[string]>().on,
};
export const edit = (on: boolean) => {
  set({editing: on, picking: false});
  mode(on ? 'edit' : '');
};
export const speed = (s: Speed) => set({speed: s});
