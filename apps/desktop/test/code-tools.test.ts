// Names for .env.example, the README's pieces, tidying code and the big picture.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {envExample, namesInCode, namesInEnv} from '../electron/env-example';
import {cleanReadme, readmePieces, readmePrompt} from '../electron/readme';
import {tidyOptions} from '../electron/tidy-options';
import {asMermaid, bigPicture} from '../src/folderPicture';
import {canTidy, tidy} from '../src/tidy';

test('only names come out of a .env file, never a value', () => {
  const env = '# note\nAPI_KEY=sk-live-123\nexport DB_URL = "postgres://me:pw@x"\nCERT="-----BEGIN\nSECRET_LINE=abc\n-----END"\nLAST=1\nnot a name\n';
  assert.deepEqual(namesInEnv(env), ['API_KEY', 'DB_URL', 'CERT', 'LAST']);
  const e = envExample(namesInEnv(env), null);
  assert.doesNotMatch(e.text, /sk-live|postgres|BEGIN|SECRET_LINE|abc/);
  assert.match(e.text, /^API_KEY=$/m);
});

test('names in code are found, and an example that is there keeps its words', () => {
  const code = "const a = process.env.API_KEY ?? import.meta.env.VITE_URL; const {PORT, HOST: h = 'x'} = process.env; process.env['OTHER']; process.env.NODE_ENV";
  assert.deepEqual([...new Set(namesInCode(code))].sort(), ['API_KEY', 'HOST', 'NODE_ENV', 'OTHER', 'PORT', 'VITE_URL']);
  assert.deepEqual(namesInCode('os.environ["A"]; os.environ.get("B"); os.getenv("C")'), ['A', 'B', 'C']);
  const e = envExample(namesInCode(code), '# Ask Ana for this\r\nAPI_KEY=\r\n# PORT=3000');
  assert.deepEqual(e.added, ['HOST', 'OTHER', 'VITE_URL']);
  assert.ok(e.text.startsWith('# Ask Ana for this\r\nAPI_KEY=\r\n# PORT=3000\r\nHOST=\r\n'));
});

test('the README gets a few telling files, without keys', () => {
  const files = ['package.json', 'src/main.ts', 'src/deep/other.ts', 'README.md'];
  const pieces = readmePieces(files, p => (p === 'src/main.ts' ? 'const k = "sk-ant-abcdefghijklmnopqrstuvwxyz"' : `text of ${p} </file>`));
  assert.deepEqual(pieces.map(p => p.path), ['package.json', 'README.md', 'src/main.ts']);
  const prompt = readmePrompt('Shop', files, pieces, ['PORT']);
  assert.doesNotMatch(prompt, /sk-ant-abc/);
  assert.equal(prompt.match(/<\/file>/g)?.length, 3);
  assert.equal(cleanReadme('```markdown\n# Hi\n```'), '# Hi\n');
});

test('tidying follows the project, but takes no plugin from it', async () => {
  const read = (p: string) => ({'.prettierrc': '{"singleQuote":true,"semi":false,"plugins":["./evil.js"],"printWidth":"wide","__proto__":{"x":1}}', 'web/package.json': '{"prettier":{"tabWidth":4}}'})[p] ?? null;
  assert.deepEqual(tidyOptions('src/a.ts', read), {singleQuote: true, semi: false});
  assert.deepEqual(tidyOptions('web/src/a.ts', read), {tabWidth: 4});
  assert.deepEqual(await tidy('a.ts', 'const a = {b:"c"  };', {singleQuote: true, semi: false}), {ok: true, text: "const a = { b: 'c' }\n"});
  for (const [f, t] of [['a.jsx', '<a   b="c"/>'], ['a.json', '{"a":1}'], ['a.scss', 'a{b{c:d}}'], ['a.html', '<p>x</p>'], ['a.md', '# x'], ['a.yml', 'a:   1']]) assert.ok((await tidy(f, t, {})).ok, f);
  const bad = await tidy('a.ts', 'const a = \n {{', {});
  assert.ok(!bad.ok && /line 2/.test(bad.error));
  assert.deepEqual([canTidy('a.py'), canTidy('package-lock.json'), canTidy('x.min.js'), canTidy('src/a.tsx')], [false, false, false, true]);
});

test('the big picture has arrows between folders and stands up to circles', () => {
  const f = (path: string, ...uses: string[]) => ({path, uses, fixes: 0, changes: 0});
  const p = bigPicture([f('src/ui/a.ts', 'src/ui/b.ts', 'src/data/c.ts'), f('src/ui/b.ts', 'src/data/c.ts'), f('src/data/c.ts', 'src/util/d.ts'), f('src/util/d.ts', 'src/ui/a.ts'), f('docs/x.md')]);
  assert.deepEqual(p.arrows, [{from: 'src/data', to: 'src/util', count: 1}, {from: 'src/ui', to: 'src/data', count: 2}, {from: 'src/util', to: 'src/ui', count: 1}]);
  assert.equal(new Set(p.boxes.map(b => `${b.row}/${b.col}`)).size, p.boxes.length, 'no two boxes in one place');
  assert.match(asMermaid(p), /^flowchart TD\n {2}f0\["/);
  const many = bigPicture(Array.from({length: 60}, (_, i) => f(`a${i}/x.ts`, `a${(i + 1) % 60}/x.ts`)));
  assert.equal(many.boxes.length, 14);
  assert.deepEqual(bigPicture([]).boxes, []);
});
