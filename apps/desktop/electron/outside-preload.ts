// The window's bridge to things outside the laptop: your phone (and, later in this file, the crew's channel).
import {ipcRenderer} from 'electron';
import type {PhoneAction, PhoneCode, PhonesView} from './phones';

export const outsideApi = {
  phones: (action: PhoneAction, id?: string): Promise<PhonesView & PhoneCode> => ipcRenderer.invoke('crewsync:phones', action, id),
};
