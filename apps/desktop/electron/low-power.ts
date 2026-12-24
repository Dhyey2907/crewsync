// Low power mode: fewer animations and slower background checks, always or only while the laptop runs on battery.
import {ipcMain, powerMonitor} from 'electron';
import type {LaptopSettingsFile} from './laptop-settings';

export const isLow = (mode: 'off' | 'battery' | 'on', onBattery: boolean) => mode === 'on' || (mode === 'battery' && onBattery);

export function followPower(settings: LaptopSettingsFile, tell: (isLow: boolean) => void): () => boolean {
  let onBattery = powerMonitor.isOnBatteryPower();
  let last = isLow(settings.get().lowPower, onBattery);
  const look = () => {
    const now = isLow(settings.get().lowPower, onBattery);
    if (now !== last) tell((last = now));
  };
  powerMonitor.on('on-battery', () => ((onBattery = true), look()));
  powerMonitor.on('on-ac', () => ((onBattery = false), look()));
  settings.onChange(look);
  ipcMain.handle('crewsync:low-power', () => last);
  return () => last;
}
