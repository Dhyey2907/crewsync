import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {firstPrompt, isDeveloperSigned, isIdle, npmTool, pathFrom, pickShell, quote, selfTestLine, typedLine, whyNoUpdates, withEnv} from '../electron/platform';

const win = pickShell('win32', {});
const mac = pickShell('darwin', {SHELL: '/bin/zsh'});
const linux = pickShell('linux', {SHELL: '/usr/bin/bash'});
const NASTY = [
  "don't", 'it\u2019s; Write-Output INJECTED; \u2018', '\u201a\u201b\u2018\u2019', "'; echo INJECTED; '", '$(echo INJECTED) `echo INJECTED` $HOME $env:USERNAME',
  'a && echo INJECTED || b | c > d', '50% off !! #comment', 'C:\\new\\table\\', 'émoji ✓ 日本',
];

test('the shell for each system, and a usable one for shells we cannot write for', () => {
  assert.deepEqual(win, {file: 'powershell.exe', args: ['-NoLogo'], kind: 'powershell', name: 'powershell'});
  assert.deepEqual(mac, {file: '/bin/zsh', args: ['-l'], kind: 'posix', name: 'zsh'});
  assert.deepEqual(linux, {file: '/usr/bin/bash', args: [], kind: 'posix', name: 'bash'});
  assert.equal(pickShell('darwin', {}).file, '/bin/zsh');
  assert.equal(pickShell('linux', {SHELL: '/bin/tcsh'}).file, '/bin/bash');
  assert.equal(pickShell('linux', {SHELL: '/usr/bin/fish'}).kind, 'fish');
  assert.deepEqual(pickShell('darwin', {SHELL: '/usr/local/bin/pwsh'}).args, ['-Login', '-NoLogo'], 'pwsh wants -Login first');
});

test('nasty text stays one plain argument in the real PowerShell', {skip: process.platform !== 'win32'}, () => {
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${NASTY.map(s => `[Console]::WriteLine(${quote('powershell', s)})`).join('; ')}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8'});
  assert.deepEqual(r.stdout.replace(/^\ufeff/, '').trimEnd().split('\r\n'), NASTY);
});

test('a first prompt reaches a program whole through the real PowerShell', {skip: process.platform !== 'win32'}, () => {
  const all = [...NASTY, 'say "hi there" now', 'curly \u201cquotes\u201d too', 'look in C:\\my dir\\'];
  const one = (s: string) => `& ${quote('powershell', process.execPath)} -e 'console.log(JSON.stringify(process.argv.slice(1)))' -- ${quote('powershell', firstPrompt(win, s))} last`;
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${all.map(one).join('; ')}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8'});
  assert.deepEqual(r.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l)), all.map(s => [s.replace(/["\u201c-\u201e]/g, "'"), 'last']));
});

const bash = ['/bin/bash', 'C:/Program Files/Git/bin/bash.exe'].find(f => existsSync(f));
test('nasty text stays one plain argument in a real bash', {skip: !bash}, () => {
  const r = spawnSync(bash!, ['--noprofile', '--norc'], {input: NASTY.map(s => `printf '%s\\n' ${quote('posix', s)}`).join('\n') + `\n${selfTestLine('posix')}\n${withEnv('posix', 'CREWSYNC_AGENT', 'gemini-cli', 'printenv CREWSYNC_AGENT')}\necho "after:$CREWSYNC_AGENT"\n`, encoding: 'utf8', env: {...process.env, CREWSYNC_AGENT: ''}});
  assert.deepEqual(r.stdout.trimEnd().split(/\r?\n/), [...NASTY, 'crewsync terminal ok: 42', 'gemini-cli', 'after:']);
});

test('fish quoting', () => assert.equal(quote('fish', "it's C:\\x"), "'it\\'s C:\\\\x'"));

test('hidden keys in a message are never typed', () => {
  assert.equal(typedLine('do this\x03rm -rf x\r\necho\tnow\x1b[A \x15 ok\u009b'), 'do this rm -rf x echo now [A ok');
});

test('commands per system', () => {
  assert.equal(withEnv('powershell', 'CREWSYNC_AGENT', 'gemini-cli', 'gemini.cmd'), "$env:CREWSYNC_AGENT='gemini-cli'; gemini.cmd; Remove-Item Env:CREWSYNC_AGENT");
  assert.deepEqual([npmTool('win32', 'npm'), npmTool('darwin', 'npm'), npmTool('linux', 'gemini')], ['npm.cmd', 'npm', 'gemini']);
  assert.equal(firstPrompt(mac, 'say "hi"'), 'say "hi"', 'only Windows PowerShell needs its double quotes changed');
});

test('telling a waiting shell from a running AI', () => {
  assert.ok(isIdle('win32', win, 'PS C:\\dev\\trip> ', undefined));
  assert.ok(!isIdle('win32', win, 'Working…', undefined));
  assert.ok(isIdle('darwin', mac, '~/trip %', 'zsh') && isIdle('darwin', mac, '', '-zsh'));
  assert.ok(isIdle('linux', linux, '', '/usr/bin/bash') && isIdle('linux', linux, '', '-bash'));
  assert.ok(!isIdle('darwin', mac, 'PS C:\\> ', 'claude') && !isIdle('linux', linux, '', 'node /usr/bin/gemini') && !isIdle('linux', linux, '', undefined));
});

test("the PATH from a login shell, whatever else its files print", () => {
  assert.equal(pathFrom('Welcome!\n__CREWSYNC_PATH__/opt/homebrew/bin:/usr/bin__END__\nbye'), '/opt/homebrew/bin:/usr/bin');
  assert.equal(pathFrom('nothing'), null);
});

test('which copies can update themselves', () => {
  const signed = 'Executable=/Applications/CrewSync.app\nAuthority=Developer ID Application: Someone (AB12CD34EF)\nAuthority=Apple Root CA';
  assert.ok(isDeveloperSigned(signed) && !isDeveloperSigned('Signature=adhoc') && !isDeveloperSigned('code object is not signed at all'));
  assert.equal(whyNoUpdates('win32', {}, () => ''), null);
  assert.equal(whyNoUpdates('darwin', {}, () => signed), null);
  assert.match(whyNoUpdates('darwin', {}, () => 'Signature=adhoc') ?? '', /isn't signed/);
  assert.equal(whyNoUpdates('linux', {APPIMAGE: '/x/CrewSync.AppImage'}, () => ''), null);
  assert.ok(whyNoUpdates('linux', {}, () => ''));
});

test("the packaging settings pass electron-builder's own check", () => {
  const require = createRequire(import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const Ajv = require('ajv');
  const ajv = new Ajv.default({allowUnionTypes: true, strict: false, validateFormats: false});
  const check = ajv.compile(require('app-builder-lib/scheme.json'));
  assert.ok(check(pkg.build), JSON.stringify(check.errors?.slice(0, 5)));
  assert.deepEqual([pkg.build.mac?.protocols?.schemes, pkg.build.linux?.protocols?.schemes], [['crewsync'], ['crewsync']]);
});
