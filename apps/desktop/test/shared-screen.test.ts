import test from 'node:test';
import assert from 'node:assert/strict';
import xterm from '@xterm/xterm';
import type {Terminal} from '@xterm/xterm';
import {terminalEnd} from '@crewsync/shared';
import {isCovered, secretSpans, SharedScreen} from '../src/sharedScreen';

const LIMIT = 16_000;
const write = (t: Terminal, d: string) => new Promise<void>(r => t.write(d, r));
const text = (t: Terminal, all = true) => {
  const b = t.buffer.active;
  return Array.from({length: t.rows + (all ? b.baseY : 0)}, (_, i) => b.getLine(i + (all ? 0 : b.baseY))!.translateToString(true).trimEnd()).join('\n');
};

/** My terminal, a teammate's copy of it, and everything that went over the wire. */
function pair(cols = 60, rows = 8, scrollback = 1000) {
  const mine = new xterm.Terminal({cols, rows, scrollback});
  const theirs = new xterm.Terminal({cols: 100, rows: 30, scrollback: 5000, windowOptions: {setWinSizeChars: true}});
  theirs.parser.registerCsiHandler({final: 't'}, p => (p[0] === 8 && theirs.resize(p[2] as number, p[1] as number), true));
  const x = {mine, theirs, wire: '', screen: new SharedScreen(mine, LIMIT, false), sync: async () => {
    for (const d of x.screen.update()) {
      assert.ok(d.length <= LIMIT && isCovered(d));
      x.wire += d + '\n';
      await write(theirs, d);
    }
  }, out: async (d: string) => {
    await write(mine, d);
    await x.sync();
  }};
  return x;
}
/** What a teammate could put together from the wire, whatever pieces it came in. */
const readable = (wire: string) => wire.replace(/\x1b\[[?\d;]*[A-Za-z]/g, '');

test('a password typed key by key never goes out, not even its first letters', async () => {
  const x = pair();
  await x.out('PS C:\\p> ');
  let line = '';
  for (const k of 'echo password=hunter2hunter2') {
    line += k;
    // What PowerShell does: go back, print the line again with colours, half of it in another colour.
    await x.out(`\x1b[1;10H\x1b[93m${line.slice(0, 4)}\x1b[37m${line.slice(4, 16)}\x1b[36m${line.slice(16)}\x1b[0m`);
  }
  await x.out('\r\npassword=hunter2hunter2\r\nPS C:\\p> ');
  assert.match(text(x.theirs), /echo password=\*{14}\npassword=\*{14}\nPS/);
  // Letter by letter the wire repeats the line; none of the versions may show any of it.
  assert.doesNotMatch(readable(x.wire), /password=[^*\s]/);
  assert.doesNotMatch(x.wire, /hunt|unte|ter2/);
});

test('one key at a time without redrawing, and a history suggestion in grey', async () => {
  const x = pair();
  for (const k of '$env:DB_PASSWORD="my dog rex"') await x.out(k);
  assert.doesNotMatch(readable(x.wire), /dog|rex|"m/);
  const y = pair();
  await y.out('PS> \x1b[93mecho\x1b[0m pas\x1b[90msword=hunter2hunter2\x1b[0m\x1b[9G');
  assert.doesNotMatch(y.wire, /hunt/);
});

test('what counts as a secret', () => {
  const cover = (s: string) => secretSpans(s).reduce((t, [a, b]) => t.slice(0, a) + '*'.repeat(b - a) + t.slice(b), s);
  for (const [line, secret] of [
    ['DB_PASSWORD=abc', 'abc'], ['"password": "a b c"', 'a b c'], ['mysql --password s3cret', 's3cret'], ['API_KEY: xyz', 'xyz'],
    ['Authorization: Bearer abc.def', 'abc.def'], ['postgres://bob:pw1@db/x', 'pw1'], ['key sk-ant-abc', 'sk-ant-abc'], ['ghp_abc', 'ghp_abc'],
    ['eyJhbGci.eyJzdWIi.sig', 'eyJhbGci'], ['github_pat_11AA', 'github_pat_11AA'],
  ]) assert.ok(!cover(line).includes(secret), line);
  for (const line of ['npm run build', 'task-list done', 'forgot your password?', 'https://example.com:8080/a@b', 'used 1200 tokens: fine', 'git commit -m "x"']) assert.equal(cover(line), line);
});

test('a secret that runs on over several rows, and a private key that scrolls by', async () => {
  const x = pair(20, 6);
  await x.out('token=' + 'Zq9'.repeat(20) + '\r\nok');
  assert.doesNotMatch(x.wire, /Zq9|q9Z/);
  assert.match(text(x.theirs), /ok/);
  const y = pair(70, 6);
  await y.out('before\r\n-----BEGIN RSA PRIVATE KEY-----\r\n');
  for (let i = 0; i < 30; i++) await y.out(`MIIEow${i}IBAAKCAQEA\r\n`);
  await y.out('-----END RSA PRIVATE KEY-----\r\nafter that\r\n');
  assert.doesNotMatch(y.wire, /MII/);
  assert.match(text(y.theirs), /before[\s\S]*after that/);
});

test('teammates see the same screen: scrolling, colours, wide letters, clearing, full-screen programs', async () => {
  const x = pair(40, 6, 20);
  for (let i = 0; i < 60; i++) await x.out(`\x1b[3${i % 8}mline ${i}\x1b[0m 日本 é\r\n${i % 7 ? '' : 'two\r\nmore\r\n'}`);
  assert.equal(text(x.theirs, false), text(x.mine, false));
  for (let i = 0; i < 60; i++) assert.ok(text(x.theirs).includes(`line ${i} 日本 é`), `line ${i} is in the history`);
  assert.equal(x.theirs.buffer.active.getLine(x.theirs.buffer.active.baseY)!.getCell(0)!.getFgColor(), x.mine.buffer.active.getLine(x.mine.buffer.active.baseY)!.getCell(0)!.getFgColor());
  await x.out('\x1b[?1049h\x1b[2J\x1b[Hfull screen\x1b[4;3Hhere');
  assert.equal(text(x.theirs, false), text(x.mine, false));
  assert.equal(x.theirs.buffer.active.type, 'alternate');
  await x.out('\x1b[?1049l');
  assert.equal(text(x.theirs, false), text(x.mine, false));
  await x.out('\x1b[2J\x1b[Hcleared\r\n> ');
  assert.equal(text(x.theirs, false), text(x.mine, false));
  assert.deepEqual([x.theirs.buffer.active.cursorX, x.theirs.buffer.active.cursorY], [2, 1]);
  x.mine.resize(30, 9);
  await x.out('after the resize\r\n');
  assert.equal(text(x.theirs, false), text(x.mine, false));
});

test('more output at once than the terminal remembers is no problem', async () => {
  const x = pair(40, 6, 20);
  await x.out('start\r\n');
  await x.out(Array.from({length: 500}, (_, i) => `row ${i}\r\n`).join(''));
  assert.equal(text(x.theirs, false), text(x.mine, false));
  await x.out('end\r\n');
  assert.equal(text(x.theirs, false), text(x.mine, false));
});

test('what was there before sharing began stays private, also after a resize', async () => {
  const x = pair();
  await write(x.mine, 'my private notes\r\nPS> ');
  x.screen = new SharedScreen(x.mine, LIMIT, true);
  await x.out('\x1b[2;3H');
  assert.equal(x.wire, '', 'moving the cursor alone shows nobody an empty terminal');
  await x.out('\x1b[2;6Hdir\r\nfile.txt\r\nPS> ');
  x.mine.resize(50, 10);
  await x.out('cd x\r\n');
  assert.doesNotMatch(x.wire, /private notes/);
  assert.match(text(x.theirs), /file\.txt/);
  await x.out('\x1b[2J\x1b[Hfresh\r\n');
  assert.match(text(x.theirs), /fresh/);
});

// Without ESC[1J: xterm 6.0.0 itself crashes on that one in the bottom row.
test('random output: the copy always matches', async () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 5; round++) {
    const x = pair(12 + rnd(40), 3 + rnd(10), 60);
    for (let i = 0; i < 40; i++) {
      let d = '';
      for (let k = rnd(6); k >= 0; k--) {
        d += [() => 'word '.repeat(rnd(9)), () => '\r\n', () => `\x1b[${1 + rnd(12)};${1 + rnd(40)}H`, () => '\x1b[K', () => (rnd(2) ? '\x1b[J' : '\x1b[2J'), () => `\x1b[4${rnd(8)}m`, () => '\x1b[0m', () => `\x1b[${rnd(4)}L`, () => '\n'.repeat(rnd(15)), () => 'x'.repeat(rnd(60)), () => `\x1b[2;${3 + rnd(3)}r`, () => '\x1b[r'][rnd(12)]();
      }
      await x.out(d);
      if (!x.wire) assert.equal(text(x.mine).trim(), '', 'nothing sent, so there is nothing to see');
      else assert.equal(text(x.theirs, false), text(x.mine, false), `round ${round}, step ${i}, ${JSON.stringify(d)}`);
    }
  }
});

test('someone who comes in late sees the whole screen, also the parts that did not change for a long time', async () => {
  const x = pair(80, 24);
  await x.out('\x1b[2J\x1b[HTHE TITLE THAT NEVER CHANGES\r\nsecond line');
  let kept = '';
  let seen = x.wire.length;
  for (let i = 0; i < 300; i++) {
    await x.out(`\x1b[10;1Hstep ${i} ${'='.repeat(50 + (i % 20))}\x1b[K`);
    kept = terminalEnd(kept + x.wire.slice(seen));
    seen = x.wire.length;
  }
  assert.ok(x.wire.length > 40_000, 'more than the room keeps');
  const late = new xterm.Terminal({cols: 100, rows: 30, scrollback: 5000, windowOptions: {setWinSizeChars: true}});
  late.parser.registerCsiHandler({final: 't'}, p => (p[0] === 8 && late.resize(p[2] as number, p[1] as number), true));
  await write(late, kept);
  assert.match(text(late), /THE TITLE THAT NEVER CHANGES/);
  assert.match(text(late), /step 299/);
});

test('what was on a full-screen program before sharing began stays private, however much follows', async () => {
  const mine = new xterm.Terminal({cols: 80, rows: 24});
  await write(mine, 'PRIVATE IN THE SHELL\r\n$ vim\x1b[?1049h\x1b[HPRIVATE FROM BEFORE');
  const screen = new SharedScreen(mine, LIMIT, true);
  let wire = '';
  for (let i = 0; i < 300; i++) {
    await write(mine, `\x1b[10;1Hstep ${i} ${'='.repeat(50 + (i % 20))}\x1b[K`);
    wire += screen.update().join('');
  }
  await write(mine, '\x1b[?1049l'); // the program closes: the shell from before is back
  wire += screen.update().join('');
  await write(mine, '\r\n$ npm test\r\n');
  wire += screen.update().join('');
  assert.doesNotMatch(wire, /PRIVATE/);
  assert.match(wire, /npm test/);
});

test('the same in a plain terminal: earlier lines stay private, and lines that were already shown stay shown', async () => {
  const mine = new xterm.Terminal({cols: 80, rows: 24, scrollback: 1000});
  await write(mine, 'PRIVATE ONE\r\nPRIVATE TWO\r\nPRIVATE THREE\r\n$ ');
  const screen = new SharedScreen(mine, LIMIT, true);
  await write(mine, '\x1b[2;1HSHOWN LATER\x1b[K\x1b[5;1H');
  let wire = screen.update().join('');
  for (let i = 0; i < 300; i++) {
    await write(mine, `\x1b[10;1Hstep ${i} ${'='.repeat(50 + (i % 20))}\x1b[K`);
    wire += screen.update().join('');
  }
  mine.resize(9, 24); // breaks the old lines into pieces
  wire += screen.update().join('');
  mine.resize(80, 24);
  wire += screen.update().join('');
  assert.doesNotMatch(readable(wire), /PRIVATE|TWO|THREE|RIVAT/);
  const theirs = new xterm.Terminal({cols: 80, rows: 24});
  await write(theirs, wire);
  assert.match(text(theirs), /step 299/);
  assert.match(text(theirs), /SHOWN LATER/);
});
