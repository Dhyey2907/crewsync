import {test} from 'node:test';
import assert from 'node:assert/strict';
import {looksSecret, redactSecrets} from '@crewsync/shared';
import {secretSpans} from '../src/sharedScreen';

const S = 'hunter2-blue-sky';
const lines = [
  `$env:DB_PASSWORD="${S}"`, `$env:DB_PASSWORD = '${S}'`, `export API_KEY=${S}`, `DB_PASS=${S}`, `password: ${S}`,
  `"dbPassword": "${S}"`, `curl -H "Authorization: Bearer ${S}-1234"`, `postgres://ana:${S}@db.example/x`,
];
for (const l of lines)
  test(`hidden everywhere: ${l.replace(S, '…')}`, () => {
    assert.ok(!redactSecrets(l).includes(S), redactSecrets(l));
    assert.ok(looksSecret(l));
    const shown = [...l];
    for (const [a, b] of secretSpans(l)) shown.fill('*', a, b);
    assert.ok(!shown.join('').includes(S), shown.join(''));
  });
test('ordinary words stay', () => {
  for (const l of ['the password is on the fridge', 'bypass: enabled now', 'maxTokens: 200000', 'http://localhost:5173/a@b', 'tests pass: all of them'.replace('pass:', 'passed:')])
    assert.equal(redactSecrets(l), l);
});
