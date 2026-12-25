// Next to the project's files: a README written with your AI, and the names your app needs in .env.example.
// Both show what they would write first, and both can be undone under Restore.
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Markdown} from '@astryxdesign/core/Markdown';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {useLaptopSettings} from './Look';

export default function ProjectDocs() {
  const [laptop] = useLaptopSettings();
  const [said, setSaid] = useState<string | null>(null);
  const [env, setEnv] = useState<{text: string; added: string[]; had: number} | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [draft, setDraft] = useState<{text: string; file: string; isNew: boolean} | null>(null);
  const [view, setView] = useState('read');
  const [error, setError] = useState<string | null>(null);
  if (!laptop?.readmeWriter && !laptop?.envExample) return null;
  const write = async () => {
    setSaid(null);
    setIsWriting(true);
    const r = await window.crewsync.docs.readme();
    setIsWriting(false);
    if (!r.ok || !r.text) return setSaid(r.error ?? 'Your AI gave no answer');
    setError(null);
    setView('read');
    setDraft({text: r.text, file: r.file ?? 'README.md', isNew: !!r.isNew});
  };
  const names = async () => {
    setSaid(null);
    setError(null);
    const e = await window.crewsync.docs.env();
    if (!e) return;
    if (!e.added.length) return setSaid(e.had ? '.env.example already has every name this project uses.' : 'This project does not use any settings from a .env file.');
    setEnv(e);
  };
  return (
    <VStack gap={2}>
      <HStack gap={2} wrap="wrap">
        {laptop.readmeWriter && <Button label={isWriting ? 'Your AI is writing…' : 'Write a README'} size="sm" isDisabled={isWriting} onClick={() => void write()} />}
        {laptop.envExample && <Button label="Make .env.example" size="sm" onClick={() => void names()} />}
      </HStack>
      {said && <Text type="supporting" color="secondary">{said}</Text>}
      <Dialog isOpen={!!env} onOpenChange={o => !o && setEnv(null)} width={520} maxHeight="85dvh" padding={6}>
        <VStack gap={4} style={{overflow: 'auto'}}>
          <Heading level={3}>{env?.had ? 'Add to .env.example' : 'Make .env.example'}</Heading>
          <Text>It tells your crew which settings to fill in. Only the names go in it, never what is in your .env file.</Text>
          <TextArea label="What the file will say" value={env?.text ?? ''} onChange={() => {}} rows={10} isReadOnly />
          <Text type="supporting" color="secondary">CrewSync never sends files that start with .env, this one neither. Commit it with Git to share it.</Text>
          {error && <Text color="secondary">{error}</Text>}
          <HStack gap={2}>
            <Button
              label={env?.added.length === 1 ? 'Save 1 name' : `Save ${env?.added.length ?? 0} names`}
              variant="primary"
              onClick={() =>
                void window.crewsync.docs.saveEnv().then(r => {
                  if (!r.ok) return setError(r.error ?? 'Could not save it');
                  setEnv(null);
                  setSaid('Saved as .env.example in the project folder.');
                })
              }
            />
            <Button label="Cancel" variant="ghost" onClick={() => setEnv(null)} />
          </HStack>
        </VStack>
      </Dialog>
      <Dialog isOpen={!!draft} onOpenChange={o => !o && setDraft(null)} width={760} maxHeight="90dvh" padding={6} purpose="form">
        <VStack gap={4} style={{overflow: 'auto'}}>
          <Heading level={3}>{draft?.isNew ? 'A README for this project' : `A new ${draft?.file ?? 'README'}`}</Heading>
          <Text color="secondary">Your AI wrote this from the project's files, so check that it is right. Nothing is saved yet.</Text>
          <HStack>
            <SegmentedControl label="Show" value={view} onChange={setView} size="sm">
              <SegmentedControlItem value="read" label="Read" />
              <SegmentedControlItem value="change" label="Change" />
            </SegmentedControl>
          </HStack>
          {view === 'read' ? <Markdown>{draft?.text ?? ''}</Markdown> : <TextArea label="README" value={draft?.text ?? ''} onChange={text => setDraft(d => d && {...d, text})} rows={18} />}
          {error && <Text color="secondary">{error}</Text>}
          <HStack gap={2} wrap="wrap">
            <Button
              label={draft?.isNew ? 'Save it' : 'Save it over the old one'}
              variant="primary"
              onClick={() =>
                void window.crewsync.docs.saveReadme(draft!.text).then(r => {
                  if (!r.ok) return setError(r.error ?? 'Could not save it');
                  setSaid(`Saved as ${draft!.file}. The version before is under Restore.`);
                  setDraft(null);
                })
              }
            />
            <Button label="Throw it away" variant="ghost" onClick={() => setDraft(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
