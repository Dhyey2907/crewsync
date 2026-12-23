// Keeping the installed app up to date from the GitHub releases. New versions download in the
// background; nothing restarts by itself (that would stop a working AI): the person presses
// "Restart and update", or it installs when they close CrewSync. Off switch: "Update automatically".
import {app} from 'electron';
import {autoUpdater} from 'electron-updater';

export type UpdateState = {
  state: 'unsupported' | 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'error';
  version?: string;
  percent?: number;
  error?: string;
  why?: string; // for 'unsupported' in an installed app: what to do instead
};

const EVERY = 4 * 3600_000;

export class Updates {
  view: UpdateState = {state: 'idle'};
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private changed: (v: UpdateState) => void, private whyNot: string | null = null) {
    if (!app.isPackaged || whyNot) {
      this.view = {state: 'unsupported', ...(whyNot ? {why: whyNot} : {})};
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater.logger = null;
    autoUpdater.on('checking-for-update', () => this.set({state: 'checking'}));
    autoUpdater.on('update-not-available', () => this.set({state: 'current'}));
    autoUpdater.on('update-available', i => this.set({state: 'downloading', version: i.version, percent: 0}));
    autoUpdater.on('download-progress', p => this.set({state: 'downloading', version: this.view.version, percent: Math.round(p.percent)}));
    autoUpdater.on('update-downloaded', i => this.set({state: 'ready', version: i.version}));
    autoUpdater.on('error', e => this.set({state: 'error', error: String(e?.message ?? e).split('\n')[0].slice(0, 200)}));
  }

  private set(v: UpdateState) {
    this.view = v;
    this.changed(v);
  }

  /** The switch: check now and every few hours, or not at all (and don't install on close either). */
  setAuto(on: boolean) {
    if (!app.isPackaged || this.whyNot) return;
    autoUpdater.autoInstallOnAppQuit = on;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!on) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), EVERY);
  }

  async check() {
    if (!app.isPackaged || this.whyNot || ['checking', 'downloading', 'ready'].includes(this.view.state)) return;
    try {
      await autoUpdater.checkForUpdates();
    } catch {
      // reported through the 'error' event
    }
  }

  install(): boolean {
    if (this.view.state !== 'ready') return false;
    autoUpdater.quitAndInstall(true, true); // no installer window, and open CrewSync again afterwards
    return true;
  }
}
