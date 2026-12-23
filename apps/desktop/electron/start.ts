// Which project this CrewSync is for, which browser profile it uses, and starting another one next to it.
//
// Each open project is its own program (see projects.ts). They can't share one browser profile, so the
// project someone used before this existed keeps the original one, and every other project gets its own.
import {app} from 'electron';
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {projectKey, readOpen, sendTo} from './projects';

export const isTestRun = () => !app.isPackaged || !!process.env.CREWSYNC_PROJECT;

/** Folder and invite link handed over by the CrewSync that started this one. Read once: terminals must not inherit them. */
export function takeHandedOver(): {dir: string | null; link: string | null} {
  const dir = process.env.CREWSYNC_OPEN_PROJECT ?? null;
  const link = process.env.CREWSYNC_OPEN_LINK ?? null;
  delete process.env.CREWSYNC_OPEN_PROJECT;
  delete process.env.CREWSYNC_OPEN_LINK;
  return {dir: dir && existsSync(dir) ? resolve(dir) : null, link};
}

function profileDir(home: string, dir: string): string | null {
  const key = projectKey(dir);
  if (isTestRun()) return join(home, 'profile', key); // tests never touch the installed app's profile
  const file = join(home, 'main-project.json');
  let main = '';
  try {
    main = String((JSON.parse(readFileSync(file, 'utf8')) as {key: string}).key);
  } catch {
    main = key;
    mkdirSync(home, {recursive: true});
    writeFileSync(file, JSON.stringify({key}));
  }
  return main === key ? null : join(app.getPath('userData'), 'projects', key);
}

/**
 * Call before the app is ready. False: another CrewSync does it, and this one is on its way out.
 * `handed` means the person chose this very folder, so an open project elsewhere is no reason to stop.
 */
export function startHere(home: string, dir: string, handed: boolean): boolean {
  if (!isTestRun() && !handed) {
    // The icon or an invite link, while CrewSync is open: come to the window that is there.
    const open = readOpen(home);
    const target = open.find(e => projectKey(e.dir) === projectKey(dir)) ?? open[0];
    if (target) {
      const link = process.argv.find(a => a.startsWith('crewsync:'));
      void sendTo(target, link ? {cmd: 'link', link} : {cmd: 'show'}).then(ok => {
        if (!ok) {
          // It isn't there any more (a crash or a power cut left its file behind): start normally.
          rmSync(join(home, 'open-projects', `${projectKey(target.dir)}.json`), {force: true});
          app.relaunch();
        }
        app.exit(0);
      });
      return false;
    }
  }
  if (!app.commandLine.hasSwitch('user-data-dir')) {
    const profile = profileDir(home, dir);
    if (profile) {
      mkdirSync(profile, {recursive: true});
      app.setPath('userData', profile);
    }
  }
  if (isTestRun() || app.requestSingleInstanceLock()) return true;
  app.quit();
  return false;
}

/** Start CrewSync in another folder, next to this one. */
export function startBeside(home: string, dir: string, link: string | null, choices: Record<string, string> | null) {
  const key = projectKey(dir);
  // The first time in a folder, the window starts with the same small choices (which notices are on, and so on).
  if (choices) {
    mkdirSync(join(home, 'first-choices'), {recursive: true});
    writeFileSync(join(home, 'first-choices', `${key}.json`), JSON.stringify(choices));
  }
  const env: NodeJS.ProcessEnv = {...process.env, ...(link ? {CREWSYNC_OPEN_LINK: link} : {})};
  // The folder goes in the environment, not on the command line, where anything that can start CrewSync could set it.
  if (isTestRun()) env.CREWSYNC_PROJECT = dir;
  else env.CREWSYNC_OPEN_PROJECT = dir;
  const child = spawn(process.execPath, app.isPackaged ? [] : [app.getAppPath()], {env, detached: true, stdio: 'ignore'});
  child.on('error', () => undefined);
  child.unref();
}

export function takeFirstChoices(home: string, dir: string): Record<string, string> | null {
  const file = join(home, 'first-choices', `${projectKey(dir)}.json`);
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    rmSync(file, {force: true});
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => e[0].startsWith('crewsync.') && typeof e[1] === 'string'));
  } catch {
    return null;
  }
}
