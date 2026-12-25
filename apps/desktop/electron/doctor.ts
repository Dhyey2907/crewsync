// Is everything there that CrewSync works with, and can this laptop reach the relay? Both only when someone asks.
import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

export type Finding = {id: string; label: string; state: 'ok' | 'missing' | 'unknown'; isOptional?: boolean; text: string; command?: string; url?: string};
type Ran = {isOk: boolean; out: string};
export type Run = (command: string) => Promise<Ran>;

const version = (s: string) => s.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? '';
/** What to do about each thing that can be missing, on this kind of laptop. */
export async function look(platform: NodeJS.Platform, run: Run, project: {hasPackages: boolean; hasScripts: boolean}): Promise<Finding[]> {
  const win = platform === 'win32';
  const mac = platform === 'darwin';
  // On a Mac without Apple's tools, "git" only opens an install window, so ask for the tools first.
  const hasGit = async (): Promise<Ran> => (mac && !(await run('xcode-select -p')).isOk ? {isOk: false, out: ''} : run('git --version'));
  const [claude, signedIn, git, who, node, gh, ghIn] = await Promise.all([run('claude --version'), run('claude auth status'), hasGit(), run('git config user.name'), run('node --version'), run('gh --version'), run('gh auth status')]);
  const all: Finding[] = [];
  all.push(
    claude.isOk
      ? {id: 'claude', label: 'Claude Code', state: 'ok', text: `Version ${version(claude.out)}`}
      : {id: 'claude', label: 'Claude Code', state: 'missing', text: 'Your AI. CrewSync starts it in your terminal.', command: win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash'},
  );
  if (claude.isOk) {
    // Only yes or no is read from this: who you are is no business of CrewSync.
    const m = signedIn.out.match(/"loggedIn"\s*:\s*(true|false)/)?.[1];
    all.push({
      id: 'signed-in',
      label: 'Signed in to Claude Code',
      state: m === 'true' ? 'ok' : m === 'false' ? 'missing' : 'unknown',
      text: m === 'true' ? 'Yes, with your own account' : m === 'false' ? 'Sign in with your own account. CrewSync never sees it.' : "This version doesn't say. Start it once: it asks you to sign in if needed.",
      ...(m === 'true' ? {} : {command: m === 'false' ? 'claude auth login' : 'claude'}),
    });
  }
  all.push(
    git.isOk
      ? {id: 'git', label: 'Git', state: 'ok', text: `Version ${version(git.out)}`}
      : {id: 'git', label: 'Git', state: 'missing', text: 'Keeps versions of your project.', ...(win ? {command: 'winget install --id Git.Git -e'} : mac ? {command: 'xcode-select --install'} : {url: 'https://git-scm.com/downloads'})},
  );
  if (git.isOk && !who.out.trim()) all.push({id: 'git-name', label: 'Your name in Git', state: 'missing', text: 'Git wants a name on every commit. Change the words between the quotes first.', command: 'git config --global user.name "Your Name"'});
  const major = Number(version(node.out).split('.')[0]);
  all.push(
    node.isOk && major >= 20
      ? {id: 'node', label: 'Node.js', state: 'ok', text: `Version ${version(node.out)}`}
      : {id: 'node', label: 'Node.js', state: 'missing', isOptional: !project.hasScripts, text: node.isOk ? `Version ${version(node.out)} is old. Many projects want 20 or newer.` : 'Runs most web projects and their dev servers.', ...(win ? {command: 'winget install --id OpenJS.NodeJS.LTS -e'} : {url: 'https://nodejs.org/en/download'})},
  );
  if (node.isOk && project.hasScripts && !project.hasPackages) all.push({id: 'packages', label: "This project's packages", state: 'missing', text: 'Not installed yet, so its dev server will not start.', command: win ? 'npm.cmd install' : 'npm install'});
  all.push(
    gh.isOk && ghIn.isOk
      ? {id: 'gh', label: 'GitHub', state: 'ok', isOptional: true, text: 'Ready for issues and pull requests'}
      : {id: 'gh', label: 'GitHub', state: 'missing', isOptional: true, text: gh.isOk ? 'Installed, but not signed in.' : 'Only for GitHub issues and pull requests.', ...(gh.isOk ? {command: 'gh auth login'} : win ? {command: 'winget install --id GitHub.cli -e'} : {url: 'https://cli.github.com'})},
  );
  return all;
}

export function checkSetup(platform: NodeJS.Platform, projectDir: string, env: NodeJS.ProcessEnv): Promise<Finding[]> {
  // Fixed commands only; through the shell because npm installs some of these as scripts.
  const run: Run = command =>
    new Promise(done => {
      const [exe, args] = platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', command]] : ['/bin/sh', ['-c', command]];
      execFile(exe, args as string[], {cwd: projectDir, env, timeout: 15_000, windowsHide: true}, (e, out, err) => done({isOk: !e, out: `${out}${err}`}));
    });
  return look(platform, run, {hasPackages: existsSync(join(projectDir, 'node_modules')), hasScripts: existsSync(join(projectDir, 'package.json'))});
}

export type Reach = {internet: boolean; relay: boolean | null; ms: number | null};
async function answersAt(url: string, isRight: (r: Response) => Promise<boolean> | boolean): Promise<number | null> {
  const at = Date.now();
  try {
    const r = await fetch(url, {signal: AbortSignal.timeout(8000), redirect: 'manual', cache: 'no-store'});
    return (await isRight(r)) ? Date.now() - at : null;
  } catch {
    return null;
  }
}
/** A plain request to two well known addresses and to the relay. Nothing about you or the project goes along. */
export async function reach(relay: string | null): Promise<Reach> {
  const isHttp = !!relay && /^https?:\/\//.test(relay);
  const [a, b, ms] = await Promise.all([
    answersAt('https://www.gstatic.com/generate_204', r => r.status === 204),
    answersAt('https://one.one.one.one/', r => r.status < 500),
    isHttp ? answersAt(`${relay.replace(/\/$/, '')}/health`, async r => r.ok && ((await r.json()) as {ok?: boolean}).ok === true) : null,
  ]);
  return {internet: a !== null || b !== null, relay: isHttp ? ms !== null : null, ms};
}
