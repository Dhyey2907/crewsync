// The only bridge between the window and the main process.
import {contextBridge, ipcRenderer} from 'electron';

export type CrewsyncConfig = {
  projectDir: string;
  room: {relay: string; roomId: string; sharing?: boolean} | null;
  identity: {id: string; name: string; agent: string} | null;
  versions: {electron: string; node: string};
};

const api = {
  config: (): Promise<CrewsyncConfig> => ipcRenderer.invoke('crewsync:config'),
  startAi: (id: string, agent: string): Promise<{ok: boolean; command?: string; error?: string}> =>
    ipcRenderer.invoke('crewsync:ai-start', id, agent),
  pty: {
    spawn: (id: string, cols: number, rows: number): Promise<{ok: boolean; shell?: string; error?: string}> =>
      ipcRenderer.invoke('crewsync:pty-spawn', id, cols, rows),
    write: (id: string, data: string) => ipcRenderer.send('crewsync:pty-write', id, data),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.send('crewsync:pty-resize', id, cols, rows),
    kill: (id: string) => ipcRenderer.send('crewsync:pty-kill', id),
    onData: (cb: (id: string, data: string) => void) => {
      const h = (_: unknown, id: string, data: string) => cb(id, data);
      ipcRenderer.on('crewsync:pty-data', h);
      return () => ipcRenderer.off('crewsync:pty-data', h);
    },
    onExit: (cb: (id: string, code: number) => void) => {
      const h = (_: unknown, id: string, code: number) => cb(id, code);
      ipcRenderer.on('crewsync:pty-exit', h);
      return () => ipcRenderer.off('crewsync:pty-exit', h);
    },
  },
};

export type CrewsyncApi = typeof api;
contextBridge.exposeInMainWorld('crewsync', api);
