// Keeps what the person's own running app reports as errors in the browser tab. Only on this laptop.
import {ipcMain, type WebContents} from 'electron';
import {addError, type AppError} from './left-notes';

export class AppErrors {
  private list: AppError[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private tell: (l: AppError[]) => void, private isOn: () => boolean) {
    ipcMain.handle('crewsync:app-errors', () => this.list);
    ipcMain.handle('crewsync:app-errors-clear', () => ((this.list = []), this.tell([])));
  }
  follow(wc: WebContents) {
    wc.on('console-message', e => {
      if (e.level !== 'error' || !this.isOn()) return;
      this.list = addError(this.list, {message: e.message, source: e.sourceId, line: e.lineNumber, page: wc.getURL()}, Date.now());
      // A page can report hundreds a second.
      this.timer ??= setTimeout(() => ((this.timer = null), this.tell(this.list)), 300);
    });
  }
}
