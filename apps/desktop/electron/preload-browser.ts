// The part of the bridge for the browser view, sharing a running app, and pictures.
import {ipcRenderer} from 'electron';
import type {BrowserState, NewMark} from './browser';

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
  pins: (pins: Array<{n: number; selector: string; page: string}>) => ipcRenderer.send('crewsync:browser-pins', pins),
  onState: on<BrowserState>('crewsync:browser'),
  onMark: on<NewMark>('crewsync:browser-mark'),
  onBlocked: on<string>('crewsync:browser-blocked'),
};
