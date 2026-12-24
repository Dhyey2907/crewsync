// "What if I change this?": what leans on a file, directly and through others, before you touch it.
import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {MapFile} from '../electron/explore';

export type Reach = {direct: string[]; further: string[]; tests: string[]; pages: string[]};
const TEST = /(^|\/)(tests?|__tests__|e2e|spec)\/|\.(test|spec)\.[^/]+$/i;
const PAGE = /\.html?$|(^|\/)(pages|routes|views|screens)\/|(^|\/)(page|index|app|main)\.[^/]+$/i;

/** Everything that uses `path`, also through other files. */
export function reach(path: string, usedBy: Map<string, string[]>): Reach {
  const direct = usedBy.get(path) ?? [];
  const seen = new Set([path, ...direct]);
  const further: string[] = [];
  for (const q = [...direct]; q.length; ) {
    for (const p of usedBy.get(q.shift()!) ?? []) {
      if (seen.has(p)) continue;
      seen.add(p);
      further.push(p);
      q.push(p);
    }
  }
  const all = [...direct, ...further];
  return {direct, further, tests: all.filter(p => TEST.test(p)), pages: all.filter(p => PAGE.test(p) && !TEST.test(p))};
}
export const whatIfPrompt = (file: string, wish: string, r: Reach) =>
  `I am thinking about changing ${file}${wish.trim() ? ` like this: ${wish.replace(/\s+/g, ' ').trim()}` : ''}. Do not change any files yet. ${r.direct.length ? `It is used by ${r.direct.slice(0, 20).join(', ')}${r.further.length ? `, and through those by ${r.further.slice(0, 20).join(', ')}` : ''}. ` : 'No other file seems to use it. '}` +
  'Read them and tell me in plain words: what could break and where I would see it, how likely that is, and the safest way to do it. End with what to check afterwards.';

export default function WhatIf({file, usedBy, who, hasGit, onAi}: {file: MapFile; usedBy: Map<string, string[]>; who: string[]; hasGit: boolean; onAi: (t: string) => void}) {
  const [wish, setWish] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const r = reach(file.path, usedBy);
  const n = r.direct.length + r.further.length;
  const list = (p: string[]) => `${p.slice(0, 12).join(', ')}${p.length > 12 ? ` and ${p.length - 12} more` : ''}`;
  const ask = async () => {
    const a = await window.crewsync.feedAi('mine', whatIfPrompt(file.path, wish, r));
    setSaid(a.ok ? null : (a.error ?? 'Your AI could not be reached'));
    if (a.ok) onAi('Your AI is thinking through the change');
  };
  return (
    <VStack gap={2} paddingBlockStart={3}>
      <Text weight="semibold">{n === 0 ? 'No other file uses this one, so a change should stay here.' : `A change here can reach ${n === 1 ? '1 other file' : `${n} other files`}.`}</Text>
      {r.direct.length > 0 && <Text type="supporting" color="secondary">{`Straight away: ${list(r.direct)}`}</Text>}
      {r.further.length > 0 && <Text type="supporting" color="secondary">{`Through those: ${list(r.further)}`}</Text>}
      {r.pages.length > 0 && <Text type="supporting" color="secondary">{`Look at afterwards: ${list(r.pages)}`}</Text>}
      {r.tests.length > 0 && <Text type="supporting" color="secondary">{`Tests that cover it: ${list(r.tests)}`}</Text>}
      {hasGit && file.risk && <Text type="supporting" color="secondary">{file.risk === 'often' ? 'This file broke often before, so take small steps.' : 'This file needed fixing more than once before.'}</Text>}
      {who.length > 0 && <Text type="supporting" color="secondary">{`${who.join(' and ')} ${who.length === 1 && who[0] !== 'You' ? 'is' : 'are'} in it or near it right now.`}</Text>}
      <TextInput label="What would you change? (optional)" value={wish} onChange={v => setWish(v.slice(0, 500))} onEnter={() => void ask()} />
      <HStack>
        <Button label="Ask my AI what could break" size="sm" variant="primary" onClick={() => void ask()} />
      </HStack>
      {said && <Text type="supporting" color="secondary">{said}</Text>}
    </VStack>
  );
}
