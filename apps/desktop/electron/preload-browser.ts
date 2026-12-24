// The part of the bridge for the browser view, sharing a running app, and pictures.
import {ipcRenderer} from 'electron';
import type {AppShareView} from './app-share';
import type {BrowserState, NewMark} from './browser';
import type {Picture} from './pictures';

type R = {ok: boolean; error?: string};
const on = <T>(channel: string) => (cb: (v: T) => void) => {
  const h = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.off(channel, h);
  };
};

export const browserApi = {
  state: (): Promise<BrowserState> => ipcRenderer.invoke('crewsync:browser-state'),
  go: (address: string): Promise<R> => ipcRenderer.invoke('crewsync:browser-go', address),
  close: (): Promise<void> => ipcRenderer.invoke('crewsync:browser-close'),
  nav: (what: 'back' | 'reload') => ipcRenderer.send('crewsync:browser-nav', what),
  place: (rect: {x: number; y: number; width: number; height: number} | null) => ipcRenderer.send('crewsync:browser-place', rect),
  cover: (isOn: boolean): Promise<string | null> => ipcRenderer.invoke('crewsync:browser-cover', isOn),
  pick: (isOn: boolean) => ipcRenderer.send('crewsync:browser-pick', isOn),
  devices: (isOn: boolean) => ipcRenderer.send('crewsync:browser-devices', isOn),
  pins: (pins: Array<{n: number; selector: string; page: string}>) => ipcRenderer.send('crewsync:browser-pins', pins),
  onState: on<BrowserState>('crewsync:browser'),
  onMark: on<NewMark>('crewsync:browser-mark'),
  onBlocked: on<string>('crewsync:browser-blocked'),
};

export const appShareApi = {
  view: (): Promise<AppShareView> => ipcRenderer.invoke('crewsync:app-share-view'),
  start: (title: string): Promise<R> => ipcRenderer.invoke('crewsync:app-share-start', title),
  stop: (): Promise<void> => ipcRenderer.invoke('crewsync:app-share-stop'),
  leave: (): Promise<void> => ipcRenderer.invoke('crewsync:app-share-leave'),
  open: (member: string): Promise<R> => ipcRenderer.invoke('crewsync:app-share-open', member),
  onChanged: on<AppShareView>('crewsync:app-share'),
};

export const picturesApi = {
  take: (from: 'clipboard' | 'app' | 'screen'): Promise<string | null> => ipcRenderer.invoke('crewsync:picture-take', from),
  keep: (data: ArrayBuffer): Promise<{ok: true; id: string; path: string} | {ok: false; error: string}> => ipcRenderer.invoke('crewsync:picture-keep', data),
  get: (id: string, people: string[]): Promise<Picture> => ipcRenderer.invoke('crewsync:picture-get', id, people),
};
