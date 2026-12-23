// The window's way to things outside the laptop: your phone, and the crew's Discord or Slack channel.
import {ipcRenderer} from 'electron';
import type {PhoneAction, PhoneCode, PhonesView} from './phones';
import type {BridgeAction, BridgeView} from './bridge';

export const outsideApi = {
  phones: (action: PhoneAction, id?: string): Promise<PhonesView & PhoneCode> => ipcRenderer.invoke('crewsync:phones', action, id),
  bridge: (action: BridgeAction): Promise<BridgeView> => ipcRenderer.invoke('crewsync:bridge', action),
  onBridgeChanged: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('crewsync:bridge-changed', listener);
    return () => {
      ipcRenderer.off('crewsync:bridge-changed', listener);
    };
  },
};
