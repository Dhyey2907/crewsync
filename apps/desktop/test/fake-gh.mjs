// A stand-in for "gh" in tests: answers from the JSON file in CREWSYNC_FAKE_GH and writes down every call there.
// It never touches the network.
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
const file = process.env.CREWSYNC_FAKE_GH;
const db = JSON.parse(readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const input = args.includes('--input') ? readFileSync(0, 'utf8') : '';
appendFileSync(`${file}.log`, `${JSON.stringify({args, input, cwd: process.cwd()})}\n`);
const fail = (text, code = 1) => (process.stderr.write(`${text}\n`), process.exit(code));
const say = v => (process.stdout.write(typeof v === 'string' ? `${v}\n` : JSON.stringify(v)), process.exit(0));
if (!db.login) fail('To get started with GitHub CLI, please run:  gh auth login', 4);
const [a, b] = args;
const what = args.find(x => /^repos\//.test(x)) ?? '';
const method = args.includes('--method') ? args[args.indexOf('--method') + 1] : 'GET';
if (a === 'api' && b === 'user') say(db.login);
if (db.fail && args.join(' ').includes(db.fail.on)) fail(db.fail.say);
if (a === 'issue' && b === 'list') say(db.issues.filter(i => i.state !== 'CLOSED'));
if (a === 'issue' && b === 'view') say({state: db.issues.find(i => i.number === Number(args[2]))?.state ?? 'OPEN'});
if (a === 'pr' && b === 'list') say(db.pulls);
if (method === 'GET' && /^repos\/[^/]+\/[^/]+$/.test(what)) say(db.base ?? 'main');
const issue = db.issues.find(i => i.number === Number(what.split('/')[4]));
if (method === 'POST' && what.endsWith('/comments')) say({id: 1});
if (method === 'PATCH' && issue) {
  issue.state = JSON.parse(input).state.toUpperCase();
  writeFileSync(file, JSON.stringify(db));
  say({number: issue.number});
}
if (method === 'POST' && what.endsWith('/pulls')) {
  const p = JSON.parse(input);
  const number = 77;
  db.pulls.push({number, title: p.title, author: {login: db.login}, headRefName: p.head, isCrossRepository: false, isDraft: p.draft});
  writeFileSync(file, JSON.stringify(db));
  say({number});
}
fail(`fake gh doesn't know: ${args.join(' ')}`);
