// Every length from 1 to 213 was read back with an independent decoder (jsQR) when this was written.
// These fingerprints keep the encoder from changing unnoticed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {qrMatrix, qrPath} from '../src/qr';

const print = (t: string) => createHash('sha256').update(qrMatrix(t).map(r => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);

test('codes are the checked ones, at small, version-7 and large sizes', () => {
  assert.equal(qrMatrix('A').length, 21);
  assert.equal(print('https://crewsync-relay.example.workers.dev/join/ABCD-EFG-HJK'), '31c14d55c16077f9');
  assert.equal(print('x'.repeat(120)), 'b91b7e904d3e58a9');
  assert.equal(print('y'.repeat(213)), '3bb4dc258df63cd7');
  assert.throws(() => qrMatrix('x'.repeat(214)), /Too long/);
});

test('the drawing has the quiet border scanners need', () => {
  const {size, path} = qrPath('A');
  assert.equal(size, 29);
  assert.ok(path.startsWith('M4 4h1v1h-1z'));
});
