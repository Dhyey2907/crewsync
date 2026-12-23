// The changelog writer: right lines, right place, and never a line lost.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {addToChangelog, changelogItems, type ChangelogItem} from '@crewsync/shared';
import {Changelog, cleanItems} from '../electron/changelog';

const item = (kind: ChangelogItem['kind'], text: string): ChangelogItem => ({kind, text, from: 'board'});
/** Every old line is still there, in the same order. */
function keeps(old: string, now: string) {
  const lines = now.split('\n');
  let at = -1;
  for (const l of old.replace(/\n$/, '').split('\n')) {
    at = lines.indexOf(l, at + 1);
    assert.ok(at >= 0, `lost: ${JSON.stringify(l)}\n${now}`);
  }
}

test('tasks and commits become lines, without repeats and housekeeping', () => {
  const items = changelogItems({
    tasks: [{title: 'Trip filters', kind: 'task'}, {title: 'crash on\nempty trip', kind: 'bug'}, {title: 'Old thing', kind: 'task'}],
    commits: ['feat(ui): dark mode', 'fix: wrong date', 'chore: bump', 'trip filters', 'Merge branch x', 'Update the changelog', 'Show <b>costs</b>', 'Add maps'],
    existing: '# Changelog\n\n## 1.0\n- Old thing.\n',
  });
  assert.deepEqual(items.map(i => `${i.kind}: ${i.text}`), ['Changed: Trip filters', 'Fixed: Crash on empty trip', 'Added: Dark mode', 'Fixed: Wrong date', 'Changed: Show \\<b>costs\\</b>', 'Added: Add maps']);
});

test('a new file, a new section and an existing section', () => {
  assert.equal(addToChangelog('', 'Unreleased', [item('Fixed', 'B'), item('Added', 'A')]), '# Changelog\n\n## Unreleased\n\n### Added\n- A\n\n### Fixed\n- B\n');

  const old = '# Changelog\n\nAll changes.\n\n## 1.0.0\n\n- First\n\n[1.0.0]: https://example.test\n';
  const one = addToChangelog(old, 'Unreleased', [item('Added', 'A')]);
  assert.equal(one, '# Changelog\n\nAll changes.\n\n## Unreleased\n\n### Added\n- A\n\n## 1.0.0\n\n- First\n\n[1.0.0]: https://example.test\n');
  keeps(old, one);

  const two = addToChangelog(one, 'unreleased', [item('Added', 'A2'), item('Changed', 'C'), item('Fixed', 'B')]);
  assert.equal(two, '# Changelog\n\nAll changes.\n\n## Unreleased\n\n### Added\n- A\n- A2\n\n### Changed\n- C\n\n### Fixed\n- B\n\n## 1.0.0\n\n- First\n\n[1.0.0]: https://example.test\n');
  keeps(one, two);
});

test('odd files keep every line: links at the end, code blocks, Windows line ends, no line end at the end', () => {
  for (const old of [
    '# Changelog\n\n## [Unreleased](https://x.test)\n\n### Fixed\n\n[Unreleased]: https://x.test\n',
    '# Log\n```\n## Unreleased\n```\n## 2.0\n* x',
    '## Unreleased\n- loose line\n## 1.0\n- y\n',
    'Just some text',
    '# Changelog\n\n## Unreleased\n\n### Added\n\n### Fixed\n- z\n',
  ]) {
    const now = addToChangelog(old, 'Unreleased', [item('Added', 'NEW A'), item('Fixed', 'NEW F')]);
    keeps(old, now);
    assert.equal(now.split('NEW A').length, 2);
    assert.equal(now.split('NEW F').length, 2);
  }
  const win = addToChangelog('# Changelog\r\n\r\n## 1.0\r\n- a\r\n', 'Unreleased', [item('Added', 'A')]);
  assert.equal(win.replace(/\r\n/g, '').includes('\n'), false);
  assert.equal(addToChangelog('x', 'Unreleased', []), 'x');
});

test('the file is written only when accepted, and only if it is still the one that was shown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crewsync-log-'));
  const file = join(dir, 'Changelog.md');
  writeFileSync(file, '# Changelog\n\n## 1.0\n- First\n');
  const log = new Changelog(dir);
  const d = log.draft([{title: 'Trip filters', kind: 'task'}, {title: `key sk-ant-${'a'.repeat(30)}`, kind: 'task'}], []);
  assert.equal(d.file, 'Changelog.md');
  assert.deepEqual(d.items.map(i => i.text), ['Trip filters']);
  const p = log.preview('Unreleased', d.items);
  assert.match(p.patch!, /\+- Trip filters/);
  assert.ok(!readFileSync(file, 'utf8').includes('Trip filters'), 'looking writes nothing');
  writeFileSync(file, '# Changelog\n\n## 1.0\n- First\n- Someone else was here\n');
  assert.match(log.write('Unreleased', d.items, p.basedOn!).error!, /changed since you looked/);
  assert.equal(log.write('Unreleased', d.items, log.preview('Unreleased', d.items).basedOn!).ok, true);
  assert.match(readFileSync(file, 'utf8'), /- Trip filters\n\n## 1\.0\n- First\n- Someone else was here\n$/);
  writeFileSync(file, Buffer.from([0x23, 0x20, 0xe9, 0x0a]));
  assert.match(log.preview('Unreleased', d.items).error!, /UTF-8/);
  assert.deepEqual(cleanItems([{kind: 'Added', text: 'a\n## b'}, {kind: 'Nope', text: 'x'}, {kind: 'Added', text: 'ok', from: 'board'}]).map(i => i.text), ['ok']);
});
