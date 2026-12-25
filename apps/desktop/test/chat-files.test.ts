// Files in chat: what is refused, and that only the right bytes are kept.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CHAT_FILE_CHUNK, CHAT_FILE_LIMIT, chatFileText, cleanFileName, parseChatFilePayload, readChatFileText, runsWhenOpened, type ChatFilePayload} from '@crewsync/shared';
import {ChatFiles} from '../electron/chat-files';

const id = 'a'.repeat(32);
const folder = () => mkdtempSync(join(tmpdir(), 'cf-'));

test('the chat text names the file, and only a proper one is read back', () => {
  assert.deepEqual(readChatFileText(chatFileText({id, size: 5, name: 'Plan [v2].pdf'}, ' Look ')), {id, size: 5, name: 'Plan _v2_.pdf', caption: 'Look'});
  assert.equal(readChatFileText(`[file ${id} 0 a.txt]`), null);
  assert.equal(readChatFileText(`[file ${id} ${CHAT_FILE_LIMIT + 1} a.txt]`), null);
  assert.equal(readChatFileText(`[file ${id} 5 ../../evil.exe]`)?.name, 'evil.exe');
  assert.equal(readChatFileText('just words'), null);
});

test('a name is only ever a name', () => {
  assert.equal(cleanFileName('C:\\Users\\x\\a.txt'), 'a.txt');
  assert.equal(cleanFileName('..'), 'file');
  assert.equal(cleanFileName('con.txt'), '_con.txt');
  assert.equal(cleanFileName('photo\u202egpj.exe'), 'photogpj.exe');
  assert.equal(cleanFileName('a.txt:stream'), 'a.txt_stream');
  assert.ok(cleanFileName(`${'x'.repeat(300)}.pdf`).endsWith('.pdf'));
  assert.ok(runsWhenOpened('setup.EXE') && !runsWhenOpened('plan.pdf'));
});

test('secrets, ignored files, folders and big files are refused', async () => {
  const dir = folder();
  const files = new ChatFiles(() => dir, () => {}, async f => f.endsWith('ignored.txt'));
  const put = (name: string, data: string | Buffer) => (writeFileSync(join(dir, name), data), join(dir, name));
  const why = async (p: string) => {
    const r = await files.offer(p);
    return r.ok ? 'sent' : r.error;
  };
  assert.match(await why(put('.env', 'A=1')), /never sent/);
  assert.match(await why(put('server.pem', 'x')), /never sent/);
  assert.match(await why(put('ignored.txt', 'x')), /gitignore/);
  assert.match(await why(put('notes.txt', 'password = "hunter2hunter2hunter2"')), /looks like it contains/);
  assert.match(await why(put('empty.txt', '')), /empty/);
  assert.match(await why(put('big.bin', Buffer.alloc(CHAT_FILE_LIMIT + 1))), /too big/);
  assert.match(await why(dir), /Folders/);
  assert.match(await why(join(dir, 'nope')), /not there/);
  mkdirSync(join(dir, '.crewsync'), {recursive: true});
  assert.match(await why(put('.crewsync/room.json', '{}')), /this laptop only/);
  assert.equal(await why(put('plan.pdf', 'hello')), 'sent');
  try {
    symlinkSync(join(dir, '.env'), join(dir, 'harmless.txt'));
  } catch {
    return; // Windows without developer mode can not make links
  }
  assert.match(await why(join(dir, 'harmless.txt')), /never sent/);
});

test('a file arrives whole from whoever has it; a wrong one is not kept', async () => {
  const people: Record<string, ChatFiles> = {};
  const dirs: Record<string, string> = {};
  const seen: number[] = [];
  const add = (who: string, change: (p: ChatFilePayload) => ChatFilePayload = p => p) => {
    dirs[who] = folder();
    people[who] = new ChatFiles(() => dirs[who], (p, to) => setImmediate(() => people[to]?.onPeer(who, change(p))), async () => false, (_id, part) => seen.push(part), 300);
  };
  add('ana');
  add('ben');
  add('eve', p => (p.kind === 'cf' ? {...p, data: Buffer.alloc(10).toString('base64')} : p));
  const data = randomBytes(CHAT_FILE_CHUNK * 7 + 123);
  writeFileSync(join(dirs.ana, 'clip.mp4'), data);
  writeFileSync(join(dirs.eve, 'clip.mp4'), data);
  const offered = await people.ana.offer(join(dirs.ana, 'clip.mp4'));
  await people.eve.offer(join(dirs.eve, 'clip.mp4'));
  assert.ok(offered.ok);
  const none = await people.ben.get(offered.file, ['gone']);
  assert.equal(none.ok, false);
  const fake = await people.ben.get(offered.file, ['eve']);
  assert.equal(fake.ok, false);
  assert.equal(existsSync(people.ben.path(offered.file.id)), false);
  // Asked in turn: the one with wrong bytes, then the one who has it.
  assert.equal((await people.ben.get(offered.file, ['eve', 'ana'])).ok, true);
  assert.ok(readFileSync(people.ben.path(offered.file.id)).equals(data));
  assert.equal(Math.max(...seen), 1);
  people.ben.saveTo(offered.file.id, join(dirs.ben, 'saved.mp4'));
  assert.ok(readFileSync(join(dirs.ben, 'saved.mp4')).equals(data));
});

test('nonsense from another laptop is ignored', () => {
  for (const bad of [null, 3, {kind: 'cf_ask', id: '../x', chunk: 0}, {kind: 'cf_ask', id, chunk: -1}, {kind: 'cf_ask', id, chunk: 1e6}, {kind: 'cf', id, chunk: 0, data: 5}]) assert.equal(parseChatFilePayload(bad), null);
  const files = new ChatFiles(folder, () => assert.fail('nothing to answer'), async () => false);
  files.onPeer('eve', {kind: 'cf', id, chunk: 0, data: 'AAAA'});
});
