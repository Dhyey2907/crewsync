// The last things that went wrong, kept in memory only, and the report someone can read, copy and send themselves.
import {release} from 'node:os';
import {redactSecrets} from '@crewsync/shared';

const KEEP = 15;

export class Problems {
  private list: Array<{at: number; where: string; text: string; times: number}> = [];
  constructor(private o: {home: string; project: () => string}) {}

  add(where: 'app' | 'window', text: string, now = Date.now()) {
    const last = this.list.at(-1);
    if (last?.text === text) {
      last.times++;
      last.at = now;
      return;
    }
    this.list.push({at: now, where, text: text.slice(0, 4000), times: 1});
    if (this.list.length > KEEP) this.list.shift();
  }

  /** Takes out who and where: the home folder, the project folder, keys, addresses of rooms. */
  clean(text: string): string {
    let out = text;
    const forms = (p: string) => [p, p.replace(/\\/g, '/'), p.replace(/\\/g, '\\\\'), encodeURI(p.replace(/\\/g, '/')), encodeURIComponent(p)];
    for (const [path, name] of [[this.o.project(), '[project]'], [this.o.home, '[home]']] as const) {
      if (path.length < 4) continue;
      for (const f of forms(path)) out = out.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), name);
    }
    return redactSecrets(out)
      .replace(/([\\/](?:Users|home)[\\/]+)[^\\/\r\n:"')]+/gi, '$1[name]')
      .replace(/\/rooms\/[\w-]+/g, '/rooms/[room]')
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');
  }

  report(app: {version: string; layout: string}): string {
    const system = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
    return [
      'What happened:',
      '',
      '',
      'What I did just before:',
      '',
      '',
      '---',
      `CrewSync ${app.version}, ${app.layout} layout`,
      `${system} ${release()}, ${process.arch}`,
      this.list.length ? 'Last errors:' : 'No errors were caught since CrewSync was opened.',
      ...this.list.map(p => `\n[${new Date(p.at).toISOString().slice(11, 19)} UTC, ${p.where}${p.times > 1 ? `, ${p.times} times` : ''}]\n${this.clean(p.text).split('\n').slice(0, 12).join('\n')}`),
    ].join('\n');
  }
}
