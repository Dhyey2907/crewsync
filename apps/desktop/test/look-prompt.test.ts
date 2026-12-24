import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseStops, lookPrompt} from '../electron/look-prompt';

test('it follows own pages and tabs, and leaves alone what could change something', () => {
  const at = (p: string, text = '') => ({href: `http://localhost:3000${p}`, text});
  const stops = chooseStops('http://localhost:3000/', [at('/', 'Home'), at('/trips', 'Trips'), at('/trips#top', 'Top'), at('/logout', 'Bye'), at('/a', 'Delete trip'), at('/log-out'), {href: 'https://example.com/', text: 'Out'}, at('/plan.pdf', 'Plan'), at('/%E0%A4%A', 'Odd')], ['Map', 'Map', 'Reset', ''], 7);
  assert.deepEqual(stops, [at('/trips', 'Trips'), at('/%E0%A4%A', 'Odd'), {tab: 'Map'}]);
  assert.equal(chooseStops('http://localhost:3000/', Array.from({length: 20}, (_, i) => at(`/p${i}`)), [], 7).length, 7);
});
test('the AI gets the pictures and what was noticed', () => {
  const p = lookPrompt([{title: 'Trips', path: '/trips', pictures: ['.crewsync/look/1-phone.jpg'], problems: ['The page is empty (phone)']}]);
  assert.match(p, /1\. \/trips \(pictures: \.crewsync\/look\/1-phone\.jpg\)\. Noticed: The page is empty \(phone\)/);
  assert.match(p, /Do not change any files yet/);
});
