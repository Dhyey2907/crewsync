import test from 'node:test';
import assert from 'node:assert/strict';
import {canon, changeColours, changeText, findText, isSource, toHex} from '../electron/source-edit';

const html = {path: 'index.html', text: '<h1>Trip planner</h1>\n<p>Tom &amp; Jerry&#39;s\n  trips</p>\n<a title="Go home">Home</a>'};
const js = {path: 'app.js', text: "el.textContent = 'Add trip';\nconst note = \"Say 'hi'\";\n// Home is nice\n"};
const jsx = {path: 'A.jsx', text: '<p>\n  Pay {n} now\n</p>\n<Button label="Save it" />'};

test('finds words where they surely stand', () => {
  assert.deepEqual(findText([html, js], 'Trip planner'), {kind: 'one', path: 'index.html', line: 1});
  assert.deepEqual(findText([html, js], "Tom & Jerry's trips"), {kind: 'one', path: 'index.html', line: 2});
  assert.deepEqual(findText([html, js], 'Home'), {kind: 'one', path: 'index.html', line: 4});
  assert.deepEqual(findText([html, js], 'Add trip'), {kind: 'one', path: 'app.js', line: 1});
  assert.deepEqual(findText([html, js], 'Nowhere'), {kind: 'none'});
  assert.deepEqual(findText([html, {...html, path: 'b.html'}], 'Trip planner'), {kind: 'many', paths: ['index.html', 'b.html']});
  assert.equal(findText([html], 'Trip').kind, 'many', 'part of a heading is not certain');
});
test('new words can never become code', () => {
  assert.match(changeText([html], 'Trip planner', '<b>A & B</b>')!.text, /<h1>&lt;b&gt;A &amp; B&lt;\/b&gt;<\/h1>/);
  assert.match(changeText([js], 'Add trip', "Ben's \\ trip")!.text, /'Ben\\'s \\\\ trip'/);
  assert.equal(changeText([html], 'Go home', 'a" onclick="x'), null);
  assert.match(changeText([html], 'Go home', 'Go back')!.text, /title="Go back"/);
  assert.match(changeText([jsx], 'Save it', 'Keep it')!.text, /label="Keep it"/);
  assert.match(changeText([{path: 'B.jsx', text: '<p>Hello</p>'}], 'Hello', '{evil}')!.text, /<p>&#123;evil&#125;<\/p>/);
  assert.match(changeText([{path: 'a.js', text: 'x = `Hello`'}], 'Hello', '${evil} `')!.text, /`\\\$\{evil\} \\``/);
  assert.equal(changeText([html, {...html, path: 'b.html'}], 'Trip planner', 'x'), null);
});
test('colours in every way of writing', () => {
  for (const c of ['#f00', '#ff0000', '#FF0000FF', 'rgb(255, 0, 0)', 'rgb(255 0 0 / 1)', 'hsl(0, 100%, 50%)', 'rgb(100%,0%,0%)']) assert.equal(canon(c), '255,0,0,1', c);
  assert.equal(canon('hsl(120 100% 25%)'), '0,128,0,1');
  assert.equal(canon('rgba(0,0,0,.5)'), '0,0,0,0.5');
  assert.equal(canon('rgb(var(--x))'), null);
  assert.equal(toHex('255,0,0,1'), '#ff0000');
  assert.equal(toHex('0,0,0,0.5'), '#00000080');
});
test('changes a colour everywhere and says which are missing', () => {
  const r = changeColours([{path: 'a.css', text: ':root{--a:#0A0}\nb{color:rgb(0,170,0);border:1px solid #111}\n#aab{top:0}'}, {path: 'b.css', text: 'c{}'}], {'0,170,0,1': '1,2,3,1', '9,9,9,1': '0,0,0,1'});
  assert.deepEqual(r.files, [{path: 'a.css', text: ':root{--a:#010203}\nb{color:#010203;border:1px solid #111}\n#aab{top:0}'}]);
  assert.deepEqual(r.missing, ['9,9,9,1']);
  // two colours swapped don't run into each other
  assert.equal(changeColours([{path: 'a.css', text: '#fff #000'}], {'255,255,255,1': '0,0,0,1', '0,0,0,1': '255,255,255,1'}).files[0].text, '#000000 #ffffff');
});
test('built and test files are left alone', () => {
  for (const p of ['dist/a.js', 'src/a.test.ts', 'package.json', 'a.min.css']) assert.equal(isSource(p), false, p);
  for (const p of ['src/a.ts', 'public/index.html', 'src/latest.css']) assert.equal(isSource(p), true, p);
});
