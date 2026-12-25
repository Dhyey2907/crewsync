// Every pop-up notice goes through here, so quiet hours hold for all of them.
import type {LaptopSettings} from '../electron/laptop-settings';
import {isQuiet} from '../electron/quiet';

let settings: LaptopSettings | null = null;
if (typeof window !== 'undefined' && window.crewsync?.laptop) {
  void window.crewsync.laptop.get().then(s => (settings ??= s));
  window.crewsync.laptop.onChanged(s => (settings = s));
}

export function popUp(title: string, options: NotificationOptions = {}): Notification | null {
  if (settings && isQuiet(settings, new Date())) return null;
  try {
    return new Notification(title, options);
  } catch {
    return null; // notices not available
  }
}
