// The window's side of electron/guardrails.ts (part of the preload bridge).
import {ipcRenderer} from 'electron';
import type {Member, Note} from '@crewsync/shared';
import type {GuardrailSettings} from './guardrails';
import type {TimeResult, TimeView} from './time';
import type {Leftover, UndoResult, UndoTurn} from './undo';

export const guard = {
  settings: (): Promise<Required<GuardrailSettings>> => ipcRenderer.invoke('crewsync:guard-settings'),
  set: (change: GuardrailSettings): Promise<boolean> => ipcRenderer.invoke('crewsync:guard-set', change),
  room: (notes: Note[], members: Member[]) => ipcRenderer.send('crewsync:guard-room', notes, members),
  brain: (): Promise<{text: string; blocked: boolean}> => ipcRenderer.invoke('crewsync:guard-brain'),
  undoList: (): Promise<{turns: UndoTurn[]; leftovers: Leftover[]}> => ipcRenderer.invoke('crewsync:undo-list'),
  undoTurn: (id: string, mode: 'ask' | 'rest' | 'all'): Promise<UndoResult> => ipcRenderer.invoke('crewsync:undo-turn', id, mode),
  putBack: (id: string): Promise<UndoResult> => ipcRenderer.invoke('crewsync:undo-put-back', id),
  undoFor: (path: string, at: number, mode: 'ask' | 'all'): Promise<UndoResult> => ipcRenderer.invoke('crewsync:undo-for', path, at, mode),
  leftover: (path: string, remove: boolean): Promise<UndoResult> => ipcRenderer.invoke('crewsync:undo-leftover', path, remove),
  time: (): Promise<TimeView> => ipcRenderer.invoke('crewsync:time-view'),
  goTo: (moment: number): Promise<TimeResult> => ipcRenderer.invoke('crewsync:time-go', moment),
  comeBack: (keep: boolean): Promise<TimeResult> => ipcRenderer.invoke('crewsync:time-back', keep),
  clearTime: (): Promise<boolean> => ipcRenderer.invoke('crewsync:time-clear'),
  onChanged: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on('crewsync:guard-changed', h);
    return () => ipcRenderer.off('crewsync:guard-changed', h);
  },
};
