import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseClientMessage, type Member} from '@crewsync/shared';
import {parseSplit, splitPrompt} from '../electron/split';
import {freshStart} from '../electron/fresh';
import {matchPerson, partMessages, type Part} from '../src/split-parts';

test('the parts of a job are read from an answer with words around it', () => {
  const t = parseSplit('Here you go:\n[{"person":"Ana","task":"Login page","detail":"Build it.","role":"frontend","why":"she did forms"},{"person":"Anyone","task":"Docs","role":"Chef"},{"task":""}]')!;
  assert.deepEqual(t.map(x => [x.person, x.task, x.role]), [['Ana', 'Login page', 'Frontend'], ['Anyone', 'Docs', '']]);
  assert.equal(parseSplit('I could not do that'), null);
  assert.equal(parseSplit('[]'), null);
  assert.match(splitPrompt('Shop', "Ana's AI: 3 Tests"), /Ana's AI: 3 Tests[\s\S]*The job: Shop/);
});

test('first parts go to people, the rest to the board, and all are sound messages', () => {
  const people = [{id: 'a', name: 'Ana'}, {id: 'b', name: 'Ben Shah'}] as Member[];
  assert.deepEqual([matchPerson(people, 'ben'), matchPerson(people, 'Anyone'), matchPerson(people, 'Zoe')], ['b', '', '']);
  const p = (to: string, task: string, isOn = true): Part => ({isOn, to, task, detail: 'x'.repeat(1500), role: 'Tests', why: ''});
  const parts = [p('a', 'One'), p('a', 'Two'), p('b', 'Three'), p('b', 'Four'), p('', 'Five'), p('b', 'Off', false)];
  const out = partMessages(parts, 'a', false, 'g'.repeat(3000), id => id);
  assert.deepEqual(out.map(m => m.type), ['set_task', 'board_add', 'handoff', 'board_add', 'board_add']);
  for (const m of out) assert.ok(parseClientMessage(JSON.stringify(m)), m.type);
  assert.equal(partMessages(parts, 'a', true, 'g', id => id)[0].type, 'board_add', 'what I am on already stays');
});

const fast = {step: 5, quiet: 30, limit: 400};
function term(write: 'note' | 'nothing' | 'quits') {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-'));
  const typed: string[] = [];
  let on = true;
  return {
    dir,
    typed,
    t: {
      folder: () => dir,
      isRunning: () => on,
      isAsking: () => false,
      output: () => String(typed.length),
      write: (d: string) => void typed.push(d),
      feed: async (text: string) => {
        typed.push(text);
        const name = text.match(/fresh-[^/]+\/(\S+\.md)/)![1];
        if (write === 'note' && /Write everything/.test(text)) setTimeout(() => writeFileSync(join(dir, name), 'Where we are: '.repeat(10)), 40);
        if (write === 'quits') on = false;
        return {ok: true};
      },
    },
  };
}

test('a fresh start clears the session only after the summary is there', async () => {
  const x = term('note');
  for (let i = 10; i < 25; i++) writeFileSync(join(x.dir, `2020-${i}.md`), 'old');
  let step = 0;
  const r = await freshStart(x.t, () => (step = x.typed.length), fast);
  assert.equal(r.ok, true);
  assert.equal(step, 1);
  assert.deepEqual(x.typed.slice(1, 3), ['/clear', '\r']);
  assert.match(x.typed[3], /^Read \S*\/fresh-[^/]+\/\S+\.md:/);
  assert.equal(readdirSync(x.dir).length, 10, 'old notes are tidied up');
  rmSync(x.dir, {recursive: true});
});

test('no summary: nothing is cleared', async () => {
  for (const how of ['nothing', 'quits'] as const) {
    const x = term(how);
    const r = await freshStart(x.t, () => assert.fail('no summary'), fast);
    assert.equal(r.ok, false);
    assert.match(r.error!, /nothing was cleared/);
    assert.equal(x.typed.includes('/clear'), false);
  }
});
