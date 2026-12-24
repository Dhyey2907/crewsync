// Files nothing seems to use. It only points at them: your AI checks each one, and nothing is deleted from here.
import {useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import type {Unused} from '../electron/find';

const size = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} bytes`);
const SHOWN = 100;
export const unusedPrompt = (files: string[]) =>
  `These files look unused, because no other file mentions their name: ${files.slice(0, 40).join(', ')}. Check each one: is it found by a pattern, a framework rule, a build step or from outside? Then list which are safe to remove and which are not, each with a short reason. Do not delete or change anything until I say so.`;

export default function UnusedFiles({onOpen, onAi}: {onOpen: ((path: string) => void) | undefined; onAi: (t: string) => void}) {
  const [files, setFiles] = useState<Unused[] | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const load = () => (setFiles(null), void window.crewsync.explore.unused().then(setFiles));
  useEffect(load, []);
  if (!files) return <Text color="secondary">Looking through the project…</Text>;
  const check = async () => {
    const r = await window.crewsync.feedAi('mine', unusedPrompt(files.map(f => f.path)));
    setSaid(r.ok ? null : (r.error ?? 'Your AI could not be reached'));
    if (r.ok) onAi('Your AI is checking the unused files');
  };
  const total = files.reduce((n, f) => n + f.size, 0);
  return (
    <VStack gap={4} style={{maxWidth: 760}}>
      <Text color="secondary">
        {files.length ? `${files.length === 1 ? '1 file' : `${files.length} files`}, ${size(total)}: no other file mentions ${files.length === 1 ? 'its' : 'their'} name. A file can still be needed, so let your AI check before anything goes.` : 'Every file is mentioned somewhere. Nothing to clean up.'}
      </Text>
      <HStack gap={2}>
        {files.length > 0 && <Button label="Have my AI check them" size="sm" variant="primary" onClick={() => void check()} />}
        <Button label="Look again" size="sm" onClick={load} />
      </HStack>
      {said && <Text type="supporting" color="secondary">{said}</Text>}
      {files.slice(0, SHOWN).map(f => (
        <HStack key={f.path} gap={3} vAlign="center">
          <StackItem size="fill" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
            <Text>{f.path}</Text>
            <Text type="supporting" color="secondary" display="block">{`${size(f.size)}, changed ${new Date(f.at).toLocaleDateString()}`}</Text>
          </StackItem>
          {onOpen && <Button label={`Open ${f.path}`} size="sm" variant="ghost" onClick={() => onOpen(f.path)}>Open</Button>}
        </HStack>
      ))}
      {files.length > SHOWN && <Text type="supporting" color="secondary">{`And ${files.length - SHOWN} more.`}</Text>}
    </VStack>
  );
}
