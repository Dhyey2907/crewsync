// This person's own switches for rules, brain, protected folders, undo and the time machine.
import {useCallback, useEffect, useState} from 'react';
import type {RoomState} from '@crewsync/shared';
import type {GuardrailSettings} from '../electron/guardrails';
import type {TimeView} from '../electron/time';
import type {Leftover, UndoTurn} from '../electron/undo';

export type Guard = {
  settings: Required<GuardrailSettings> | null;
  time: TimeView | null;
  turns: UndoTurn[];
  leftovers: Leftover[];
  set: (change: GuardrailSettings) => void;
  refresh: () => void;
};

export function useGuard(state: RoomState | null, roomId: string | undefined): Guard {
  const [settings, setSettings] = useState<Required<GuardrailSettings> | null>(null);
  const [time, setTime] = useState<TimeView | null>(null);
  const [undo, setUndo] = useState<{turns: UndoTurn[]; leftovers: Leftover[]}>({turns: [], leftovers: []});
  const refresh = useCallback(() => {
    void window.crewsync.guard.settings().then(setSettings);
    void window.crewsync.guard.time().then(setTime);
    void window.crewsync.guard.undoList().then(setUndo);
  }, []);
  useEffect(() => {
    refresh();
    const off = window.crewsync.guard.onChanged(refresh);
    return () => {
      off();
    };
  }, [refresh, roomId]);
  // The project brain is kept from the room's notes.
  const notes = state?.notes;
  const names = state?.members.map(m => `${m.id}:${m.name}`).join();
  useEffect(() => {
    if (state) window.crewsync.guard.room(state.notes, state.members);
  }, [JSON.stringify(notes), names]);
  // A new line in the room may mean this person's AI changed a file.
  const newest = state?.log[state.log.length - 1]?.id;
  useEffect(() => {
    void window.crewsync.guard.undoList().then(setUndo);
  }, [newest]);
  const set = useCallback((change: GuardrailSettings) => void window.crewsync.guard.set(change).then(refresh), [refresh]);
  return {settings, time, ...undo, set, refresh};
}

export const clock = (t: number, withSeconds = false) => {
  const d = new Date(t);
  const hm = d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', ...(withSeconds ? {second: '2-digit'} : {})});
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString([], {day: 'numeric', month: 'short'})}, ${hm}`;
};
