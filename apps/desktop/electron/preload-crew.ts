// The part of the bridge for looks, tray, replay, several projects, the editor and pair mode.
import {ipcRenderer} from 'electron';
import type {LaptopSettings} from './laptop-settings';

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
};
