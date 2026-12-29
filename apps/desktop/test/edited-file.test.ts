import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editedFile} from '../src/editedFile';

test('files an AI changed are found in the log', () => {
  assert.equal(editedFile('edited src/a file.ts'), 'src/a file.ts');
  assert.equal(editedFile('wrote notes/a.md'), 'notes/a.md');
});
test('a shared note or the tour is not a file', () => {
  assert.equal(editedFile('wrote a note: All prices are in rupees'), undefined);
  assert.equal(editedFile('wrote a note: Dead end: maps\nWhy it failed: slow'), undefined);
  assert.equal(editedFile('wrote the project tour'), undefined);
  assert.equal(editedFile('ran npm test'), undefined);
});
