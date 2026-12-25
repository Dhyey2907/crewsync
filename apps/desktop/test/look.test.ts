import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SET_COLOURS, setRules} from '../electron/colour-sets';
import {ACCENTS, cleanSettings, DEFAULTS, LaptopSettingsFile} from '../electron/laptop-settings';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every accent is readable in light and dark: on its buttons, and as text on the page', () => {
  for (const accent of ACCENTS) {
    const file = accent === 'violet' ? 'crewTheme' : `crew${accent[0].toUpperCase()}${accent.slice(1)}`;
    const src = readFileSync(new URL(`../src/themes/crew/${file}.ts`, import.meta.url), 'utf8');
    const pair = (token: string) => src.match(new RegExp(`'${token}': \\['(#\\w{6})', '(#\\w{6})'\\]`))!.slice(1, 3);
    const [color, on, muted] = [pair('--color-accent'), pair('--color-on-accent'), pair('--color-accent-muted')];
    const page = ['#f1f1f1', '#1b1b1b'];
    for (const i of [0, 1]) {
      for (const [what, bg, fg] of [['button', color[i], on[i]], ['page', page[i], color[i]], ['muted', muted[i], color[i]]]) {
        assert.ok(contrast(bg, fg) >= 4.5, `${accent} ${i ? 'dark' : 'light'} ${what}: ${contrast(bg, fg).toFixed(2)}`);
      }
    }
  }
});

test('every colour set is readable in light and dark, also next to every accent', () => {
  for (const [name, c] of Object.entries(SET_COLOURS)) {
    for (const i of [0, 1]) {
      for (const bg of [c.body, c.muted, c.card, c.popover]) {
        for (const fg of [c.text, c.textSoft]) assert.ok(contrast(bg[i], fg[i]) >= 4.5, `${name} ${i ? 'dark' : 'light'} ${bg[i]} ${fg[i]}: ${contrast(bg[i], fg[i]).toFixed(2)}`);
        assert.ok(contrast(bg[i], c.borderControl[i]) >= 3, `${name} border ${bg[i]}: ${contrast(bg[i], c.borderControl[i]).toFixed(2)}`);
      }
      for (const accent of ACCENTS) {
        const file = accent === 'violet' ? 'warmTheme' : `warm${accent[0].toUpperCase()}${accent.slice(1)}`;
        const [l, d] = readFileSync(new URL(`../src/themes/warm/${file}.ts`, import.meta.url), 'utf8').match(/'--color-accent': \['(#\w{6})', '(#\w{6})'\]/)!.slice(1, 3);
        assert.ok(contrast(c.body[i], i ? d : l) >= 4.5, `${name} ${accent}: ${contrast(c.body[i], i ? d : l).toFixed(2)}`);
      }
    }
    assert.match(setRules(name as 'slate'), /--color-background-body: light-dark\(#/);
  }
  assert.equal(setRules('paper'), '');
});

test('settings keep only what this version understands, and tell the other windows', () => {
  assert.deepEqual(cleanSettings({mode: 'light', accent: 'neon', mini: 'yes', other: 1}), {mode: 'light'});
  assert.deepEqual(cleanSettings('nonsense'), {});
  const home = mkdtempSync(join(tmpdir(), 'crewsync-look-'));
  const a = new LaptopSettingsFile(home);
  assert.deepEqual(a.get(), DEFAULTS);
  const seen: string[] = [];
  a.onChange(s => seen.push(s.accent));
  a.set({accent: 'green'});
  a.set({accent: 'green'});
  assert.deepEqual(seen, ['green']);
  assert.equal(new LaptopSettingsFile(home).get().accent, 'green');
  writeFileSync(join(home, 'laptop-settings.json'), '{half a file');
  assert.deepEqual(a.get(), DEFAULTS);
});

test('nothing that shares more is on before the person turns it on', () => {
  assert.equal(DEFAULTS.record, false);
  assert.equal(DEFAULTS.letReplay, 'ask');
  assert.equal(DEFAULTS.shareCursor, false);
  assert.equal(DEFAULTS.pairRequests, false);
});
