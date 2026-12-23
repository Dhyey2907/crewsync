// The part of the bridge for looks, tray, replay, several projects, the editor and pair mode.
import {ipcRenderer} from 'electron';
import type {LaptopSettings} from './laptop-settings';
import type {Summary} from './summary';
import type {TrayProject} from './tray';

export const listen = <A extends unknown[]>(channel: string) => (cb: (...args: A) => void) => {
  const h = (_: unknown, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.off(channel, h);
  };
};

export const crewApi = {
  laptop: {
    get: (): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-get'),
    set: (change: Partial<LaptopSettings>): Promise<LaptopSettings> => ipcRenderer.invoke('crewsync:laptop-settings-set', change),
    onChanged: listen<[LaptopSettings]>('crewsync:laptop-settings'),
  },
  tray: {
    /** What this project looks like in a few lines, for the tray and the small crew window. */
    summary: (s: Summary) => ipcRenderer.send('crewsync:summary', s),
    view: (): Promise<TrayProject[]> => ipcRenderer.invoke('crewsync:mini-view'),
    onMini: listen<[TrayProject[]]>('crewsync:mini-changed'),
    open: (key: string) => ipcRenderer.send('crewsync:mini-open', key),
    away: () => ipcRenderer.send('crewsync:mini-away'),
    height: (h: number) => ipcRenderer.send('crewsync:mini-height', h),
    onCloseAsked: listen<[]>('crewsync:close-asked'),
    close: (choice: 'tray' | 'quit', remember: boolean): Promise<void> => ipcRenderer.invoke('crewsync:close-choice', choice, remember),
  },
};
