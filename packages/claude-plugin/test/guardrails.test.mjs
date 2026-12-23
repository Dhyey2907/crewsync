// Rules, project brain and protected folders in the real hooks. The command reading needs nothing; the rest
// needs the relay (CREWSYNC_RELAY, or 127.0.0.1:8787).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {brainText, BRAIN_LIMIT} from '../hooks/brain.mjs';
import {shellHits} from '../hooks/guardrails.mjs';

const RELAY = process.env.CREWSYNC_RELAY ?? 'http://127.0.0.1:8787';
const hook = name => fileURLToPath(new URL(`../hooks/${name}.mjs`, import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'crewsync-rails-'));
const roomId = `rails-${Date.now().toString(36)}`;
const project = join(base, 'project');
mkdirSync(join(project, 'db'), {recursive: true});
mkdirSync(join(project, '.crewsync'), {recursive: true});
const settings = (more = {}) => writeFileSync(join(project, '.crewsync', 'room.json'), JSON.stringify({relay: RELAY, roomId, sharing: true, ...more}));
settings();

const hits = (command, isPowerShell = false, cwd = project) => shellHits({project, cwd, command, isPowerShell, entries: ['db', 'config/prod.json']});

test('Bash commands that change a protected path are recognised', () => {
  for (const c of [
    'echo x > db/schema.sql',
    'echo x >> ./db/schema.sql',
    'cat a.sql 2>/dev/null >db/schema.sql',
    "cat > db/schema.sql <<'EOF'\ndrop table x;\nEOF",
    'rm -rf db',
    'rm -rf ./*',
    'cd db && rm schema.sql',
    'cd src && echo hi > ../db/x',
    'mv db old-db',
    'mv x.sql db/',
    'cp x.sql db/schema.sql',
    'sed -i "s/a/b/" db/schema.sql',
    'npm test && tee DB/log.txt < x',
    'FOO=1 sudo rm "db/schema.sql"',
    'git checkout -- db/schema.sql',
    'git checkout .',
    'git reset --hard HEAD~1',
    'git clean -fd',
    'find . -name "*.sql" -delete',
    'ls db/* | xargs rm',
    'bash -c "rm db/x"',
    `python -c "open('db/x','w').write('y')"`,
    `node -e "require('fs').writeFileSync('config/prod.json','{}')"`,
    "python - <<'PY'\nopen('db/x', 'w').write('y')\nPY",
    'echo $(rm db/x)',
    'echo "$(rm db/x)"',
    'rm "$PWD/db/x"',
    'rm "$(pwd)/db/x"',
    `echo 1 > "${project.replace(/\\/g, '/')}/config/prod.json"`,
    `rm "${project.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d) => `/${d.toLowerCase()}`)}/db/x"`,
  ])
    assert.ok(hits(c).length, c);
});

test('PowerShell commands that change a protected path are recognised', () => {
  for (const c of [
    "Set-Content -Path db\\schema.sql -Value 'x'",
    "'x' | Out-File db\\schema.sql",
    "@'\ndrop table x\n'@ | Set-Content .\\db\\schema.sql",
    'Remove-Item -Recurse -Force db',
    'Get-ChildItem db -Recurse | Remove-Item',
    'Copy-Item a.sql -Destination db\\a.sql',
    'New-Item -Path db -Name x.sql -ItemType File',
    'Move-Item db\\a.sql, b.sql other',
    "[System.IO.File]::WriteAllText('db/x.sql', 'y')",
    '"x" > db/x.sql',
    'del db\\x.sql; ls',
  ])
    assert.ok(hits(c, true).length, c);
});

test('reading, and changing other things, is left alone', () => {
  for (const c of [
    'cat db/schema.sql',
    'cat db/schema.sql > copy.sql',
    'cp db/schema.sql backup/',
    'grep -r "rm db/" src',
    'ls db 2>&1 | head',
    'git diff db',
    'git status && git add db',
    'git commit -m "rm db/x > db/y"',
    'git checkout main',
    'git clean -n',
    'rm -rf dist',
    'rm dbx/file',
    'sed -n 1,5p db/schema.sql',
    `python -c "print(open('db/x').read())"`,
    `node -e "console.log(require('fs').readFileSync('db/x','utf8'))"`,
    'find db -name "*.sql"',
    'echo "cat > db/x"',
    "cat > notes.md <<'EOF'\nrm -rf db\nEOF",
    'echo hi > /dev/null',
  ])
    assert.deepEqual(hits(c), [], c);
  for (const c of ['Get-Content db\\x.sql', 'Get-Content db\\x.sql | Set-Content copy.sql', 'Select-String rm db\\*.sql', 'Copy-Item db\\x.sql -Destination y.sql']) assert.deepEqual(hits(c, true), [], c);
});

test('the brain is one short readable text; the oldest notes drop out', () => {
  const members = [{id: 'a', name: 'Ana'}];
  assert.equal(brainText([], members), '');
  const t = brainText([{kind: 'decision', text: 'Use\nPostgres # <!-- x', by: 'a', at: 0}, {kind: 'dont-redo', text: 'Login is done', by: 'zz', at: 1}], members);
  assert.match(t, /## Decisions\n\n- Use Postgres # x \(Ana, 1970-01-01\)/);
  assert.match(t, /- Login is done \(someone/);
  const many = Array.from({length: 300}, (_, i) => ({kind: 'discovery', text: `fact ${i} ${'x'.repeat(200)}`, by: 'a', at: i}));
  const long = brainText(many, members);
  assert.ok(long.length <= BRAIN_LIMIT, String(long.length));
  assert.ok(long.includes('fact 299 ') && !long.includes('fact 0 ') && /older notes left out/.test(long));
});

// ---------- with the relay ----------

const person = (id, name) => {
  const home = join(base, `home-${id}`);
  mkdirSync(home, {recursive: true});
  writeFileSync(join(home, 'identity.json'), JSON.stringify({id: `${id}-${roomId}`, name, agent: 'claude-code'}));
  return home;
};
const ana = person('ana', 'Ana');
const ben = person('ben', 'Ben');
const run = (script, home, input) => {
  const r = spawnSync(process.execPath, [hook(script)], {input: JSON.stringify({cwd: project, ...input}), env: {...process.env, CREWSYNC_HOME: home, CREWSYNC_PROJECT: ''}, encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  return out?.permissionDecisionReason ?? out?.additionalContext ?? null;
};
const post = async (who, message) => (await fetch(`${RELAY}/rooms/${roomId}/send`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memberId: `${who}-${roomId}`, message})})).json();
const state = () => fetch(`${RELAY}/rooms/${roomId}/state`).then(r => r.json());
const edit = file => ({tool_name: 'Edit', tool_input: {file_path: join(project, file)}});
const bash = command => ({tool_name: 'Bash', tool_input: {command}});

test("the host's rules reach every prompt, say when they are new, and stop when switched off", async () => {
  for (const [id, name] of [['ana', 'Ana'], ['ben', 'Ben']]) await post(id, {type: 'hello', version: 1, member: {id: `${id}-${roomId}`, name, agent: 'claude-code'}});
  assert.doesNotMatch(run('remind', ben, {prompt: 'hi'}), /Room rules/);
  await post('ana', {type: 'set_rules', text: 'Write comments in French'});
  const first = run('remind', ben, {prompt: 'hi'});
  assert.match(first, /Room rules, written by Ana[\s\S]*Write comments in French/);
  assert.match(first, /new or changed/);
  settings({rulesSeen: Date.now() + 1000});
  assert.doesNotMatch(run('remind', ben, {prompt: 'hi'}), /new or changed/);
  settings({followRules: false});
  assert.doesNotMatch(run('remind', ben, {prompt: 'hi'}), /French/);
  settings();
});

test('the brain is given when the AI starts, unless switched off or kept as a file', async () => {
  assert.equal(run('start', ben, {}), null, 'no notes, nothing to say');
  await post('ana', {type: 'add_note', kind: 'decision', text: 'Dates are stored in UTC'});
  assert.match(run('start', ben, {}), /Dates are stored in UTC \(Ana/);
  settings({brain: false});
  assert.equal(run('start', ben, {}), null);
  settings({brainFile: true});
  assert.equal(run('start', ben, {}), null);
  settings();
});

test('a protected edit is stopped, the host is asked, and after the OK it goes ahead once', async () => {
  await post('ana', {type: 'protect', path: 'db', on: true});
  assert.equal(run('guard', ben, edit('src/App.tsx')), null);
  assert.match(run('guard', ben, edit('db/schema.sql')), /protected in this room[\s\S]*Ana has been asked/);
  assert.match(run('guard', ben, bash('echo x > db/schema.sql')), /protected/);
  assert.equal(run('guard', ben, bash('cat db/schema.sql')), null);
  const open = (await state()).access.filter(r => r.status === 'open');
  assert.equal(open.length, 1, 'the command asked for the same file, so it is one question');
  await post('ana', {type: 'access_answer', id: open[0].id, answer: 'once'});
  assert.equal(run('guard', ben, edit('db/schema.sql')), null);
  assert.match(run('guard', ben, edit('db/schema.sql')), /protected/);
});

test('with the relay unreachable, protected stays protected and everything else goes ahead', async () => {
  const open = (await state()).access.find(r => r.status === 'open');
  assert.ok(readFileSync(join(project, '.crewsync', 'guardrails.json'), 'utf8').includes('"db"'));
  settings({relay: 'http://127.0.0.1:9'});
  assert.match(run('guard', ben, edit('db/schema.sql')), /can't be reached/);
  assert.match(run('guard', ben, bash('rm -rf db')), /can't be reached/);
  assert.equal(run('guard', ben, edit('src/App.tsx')), null);
  assert.equal(run('guard', ben, bash('rm -rf dist')), null);
  settings();
  // An hour's OK that was already given still counts while offline.
  await post('ana', {type: 'access_answer', id: open.id, answer: 'hour'});
  assert.equal(run('guard', ben, edit('db/other.sql')), null);
  settings({relay: 'http://127.0.0.1:9'});
  assert.equal(run('guard', ben, edit('db/other.sql')), null);
  settings();
});

test("the switch turns it off for this person's AI, but the AI can't change the switches itself", () => {
  settings({guardProtected: false});
  assert.equal(run('guard', ben, edit('db/schema.sql')), null);
  assert.match(run('guard', ana, edit('.crewsync/room.json')), /own CrewSync settings/);
  assert.match(run('guard', ana, bash('echo {} > .crewsync/room.json')), /own CrewSync settings/);
  settings();
});

test('while the project is rewound, edits are stopped', () => {
  mkdirSync(join(project, '.crewsync', 'time'), {recursive: true});
  writeFileSync(join(project, '.crewsync', 'time', 'away.json'), JSON.stringify({to: Date.now()}));
  assert.match(run('guard', ben, edit('src/App.tsx')), /rewound/);
  writeFileSync(join(project, '.crewsync', 'time', 'away.json'), 'null');
  assert.equal(run('guard', ben, edit('src/App.tsx')), null);
});
