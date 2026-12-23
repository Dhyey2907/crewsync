// What differs between Windows, Mac and Linux: the shell in the terminal, how to quote for it, how to
// tell that it is waiting for a command, and whether the app can update itself. Everything takes the
// platform as an argument, so all three can be tested on one laptop.
import {spawn, spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

export type Kind = 'powershell' | 'posix' | 'fish';
export type Shell = {file: string; args: string[]; kind: Kind; name: string};

const POSIX = ['zsh', 'bash', 'sh', 'dash', 'ksh'];
const nameOf = (file: string) => (file.trim().split(/[\\/]/).pop() ?? '').replace(/^-/, '').replace(/\.exe$/i, '').toLowerCase();

/** The person's shell. One CrewSync can't write commands for (csh, nushell) is swapped for the system's usual one. */
export function pickShell(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): Shell {
  if (platform === 'win32') return {file: 'powershell.exe', args: ['-NoLogo'], kind: 'powershell', name: 'powershell'};
  const usual = platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
  const wanted = env.SHELL?.startsWith('/') ? env.SHELL : usual;
  const known = nameOf(wanted) === 'fish' || nameOf(wanted) === 'pwsh' || POSIX.includes(nameOf(wanted));
  const file = known ? wanted : usual;
  const name = nameOf(file);
  if (name === 'pwsh') return {file, args: platform === 'darwin' ? ['-Login', '-NoLogo'] : ['-NoLogo'], kind: 'powershell', name};
  // Mac terminals open login shells: that is where Homebrew and others set the PATH.
  return {file, args: platform === 'darwin' ? ['-l'] : [], kind: name === 'fish' ? 'fish' : 'posix', name};
}

/**
 * Text as one argument that the shell takes literally. PowerShell counts curly single quotes as quote
 * marks too, so those are doubled like the plain one; otherwise a teammate's text could end the
 * argument and run something.
 */
export function quote(kind: Kind, s: string): string {
  if (kind === 'powershell') return `'${s.replace(/['\u2018-\u201b]/g, m => m + m)}'`;
  if (kind === 'fish') return `'${s.replace(/[\\']/g, m => `\\${m}`)}'`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Text to be typed into a terminal: one line, without the invisible keys (Ctrl+C, Escape, Tab) a message could hide. */
// eslint-disable-next-line no-control-regex
export const typedLine = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();

/** A first message for an AI, ready to be quoted. */
export function firstPrompt(shell: Shell, text: string): string {
  const line = typedLine(text);
  if (shell.name !== 'powershell') return line;
  // Windows PowerShell 5 splits a program's argument at double quotes. It also puts text with spaces in
  // double quotes itself, and a backslash at the very end would swallow the closing one.
  const single = line.replace(/["\u201c-\u201e]/g, "'");
  return single.includes(' ') ? single.replace(/\\+$/, m => m + m) : single;
}

/** Runs a command with one environment variable that is gone again afterwards. */
export function withEnv(kind: Kind, name: string, value: string, command: string): string {
  if (kind === 'powershell') return `$env:${name}=${quote(kind, value)}; ${command}; Remove-Item Env:${name}`;
  return `env ${name}=${quote(kind, value)} ${command}`;
}

/** npm's own commands: with .cmd on Windows, because PowerShell's script policy often blocks the .ps1 ones. */
export const npmTool = (platform: NodeJS.Platform, name: string) => (platform === 'win32' ? `${name}.cmd` : name);

/**
 * Is the shell waiting for a command (so nothing, like the person's AI, is running in it)? On Windows
 * the prompt at the end of the output tells. Elsewhere prompts look like anything, but the terminal
 * knows which program is in front.
 */
export function isIdle(platform: NodeJS.Platform, shell: Shell, tail: string, inFront: string | undefined): boolean {
  if (platform === 'win32') return /PS [^\r\n>]*>\s*$/.test(tail);
  return !!inFront && nameOf(inFront.split(' ')[0]) === shell.name;
}

export const selfTestLine = (kind: Kind) => (kind === 'powershell' ? 'Write-Output ("crewsync terminal ok: " + (6*7))' : kind === 'fish' ? 'echo "crewsync terminal ok: "(math 6 x 7)' : 'echo "crewsync terminal ok: $((6*7))"');

/** Pulls the PATH out of what a login shell printed (its start-up files may print things too). */
export const pathFrom = (out: string): string | null => out.match(/__CREWSYNC_PATH__(\/[^\r\n]*?)__END__/)?.[1] ?? null;

/**
 * An app opened from the Dock or a menu doesn't get the PATH from the person's shell files, so it
 * wouldn't find claude or gemini. Ask their shell once, at start; keep what there is if it doesn't answer.
 */
export async function shellPath(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, ms = 4000): Promise<string | null> {
  if (platform === 'win32') return null;
  const shell = pickShell(platform, env);
  if (shell.kind === 'powershell') return null;
  return new Promise(done => {
    let out = '';
    const child = spawn(shell.file, ['-ilc', 'printf "__CREWSYNC_PATH__%s__END__" "$PATH"'], {env, stdio: ['ignore', 'pipe', 'ignore']});
    const timer = setTimeout(() => (child.kill('SIGKILL'), done(null)), ms);
    child.stdout.on('data', d => (out += d));
    child.on('error', () => (clearTimeout(timer), done(null)));
    child.on('close', () => (clearTimeout(timer), done(pathFrom(out))));
  });
}

/** Is this output of `codesign -dv` that of an app signed with an Apple Developer ID? */
export const isDeveloperSigned = (out: string) => /^Authority=Developer ID Application: /m.test(out);

/** Why this copy can't update itself, or null when it can. */
export function whyNoUpdates(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, codesign: () => string): string | null {
  if (platform === 'darwin' && !isDeveloperSigned(codesign())) return "This Mac copy isn't signed by a registered Apple developer, so it can't update itself. Get new versions from the download page.";
  if (platform === 'linux' && !env.APPIMAGE) return "Only the AppImage can update itself. Get new versions where you got this one.";
  return null;
}
export const codesignInfo = (exe: string) => {
  const r = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=2', resolve(exe, '..', '..', '..')], {encoding: 'utf8', timeout: 5000});
  return `${r.stdout ?? ''}${r.stderr ?? ''}`;
};
