// Finished projects to start new ones from, kept on this laptop. Shown on the Projects page.
import {useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {Template} from '../electron/templates';

const size = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

export default function Templates({current, onUse, onBack}: {current: string; onUse: (name: string) => void; onBack: () => void}) {
  const [all, setAll] = useState<Template[]>([]);
  const [name, setName] = useState(current);
  const [said, setSaid] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const load = () => void window.crewsync.templates.list().then(setAll);
  useEffect(load, []);
  const run = async (what: Promise<{ok: boolean; error?: string}>, done: string) => {
    setIsBusy(true);
    setSaid('');
    const r = await what;
    setIsBusy(false);
    if (r.ok) setSaid(done);
    else if (r.error) setSaid(r.error);
    load();
  };
  return (
    <VStack gap={5}>
      <Text color="secondary">A template is a copy of a project to start new ones from. Secrets and files in .gitignore are never in it.</Text>
      {all.length > 0 && (
        <VStack gap={3} style={{maxHeight: '36vh', overflowY: 'auto'}}>
          {all.map(t => (
            <HStack key={t.name} gap={2} vAlign="center" wrap="wrap">
              <StackItem size="fill" style={{minWidth: 0}}>
                <Text weight="semibold" maxLines={1}>{t.name}</Text>
                <Text type="supporting" color="secondary">{`${size(t.size)}, ${new Date(t.at).toLocaleDateString()}`}</Text>
              </StackItem>
              <Button label={`Start a project from ${t.name}`} size="sm" variant="primary" onClick={() => onUse(t.name)}>Start a project</Button>
              <Button label={`Save ${t.name} to send it`} size="sm" isDisabled={isBusy} onClick={() => void run(window.crewsync.templates.share(t.name), 'Saved. Send the file to a friend: they add it on this page.')}>Save to send…</Button>
              <Button label={`Remove ${t.name}`} size="sm" variant="ghost" isDisabled={isBusy} onClick={() => void run(window.crewsync.templates.remove(t.name), `${t.name} is in the Windows bin now.`)}>Remove</Button>
            </HStack>
          ))}
        </VStack>
      )}
      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill"><TextInput label="Make one from the project that is open" value={name} onChange={setName} /></StackItem>
        <Button label={isBusy ? 'One moment…' : 'Make the template'} isDisabled={isBusy || !name.trim()} onClick={() => void run(window.crewsync.templates.save(name), 'Your template is ready.')} />
      </HStack>
      <VStack gap={2}>
        <HStack><Button label="Add one from a file…" size="sm" isDisabled={isBusy} onClick={() => void run(window.crewsync.templates.add(), 'Added.')} /></HStack>
        <Text type="supporting" color="secondary">Only add templates from people you trust: their code runs on your laptop when you start the app.</Text>
      </VStack>
      {said && <Text style={{overflowWrap: 'anywhere'}}>{said}</Text>}
      <HStack><Button label="Back" variant="ghost" onClick={onBack} /></HStack>
    </VStack>
  );
}
