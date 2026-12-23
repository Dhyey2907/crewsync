// "Merge both" on a file two people changed: together without an AI where the changes don't overlap,
// with your own AI for the lines both changed. Nothing is saved until you agree.
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Dialog} from '@astryxdesign/core/Dialog';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import type {MergeView} from '../../electron/quality';
import {addSpend} from './spend';

export default function MergeButton({id, from, onSaved}: {id: string; from: string; onSaved: () => void}) {
  const [m, setM] = useState<MergeView | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [isOff, setIsOff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    setError(null);
    const {settings} = await window.crewsync.quality.view();
    setAiOn(settings.mergeAi);
    setIsOff(!settings.merge);
    setM(settings.merge ? await window.crewsync.quality.merge(id) : {ok: true});
  };
  const close = () => {
    window.crewsync.quality.mergeClose(id);
    setM(null);
  };
  const askAi = async () => {
    setBusy(true);
    setError(null);
    if (!aiOn) await window.crewsync.quality.set({mergeAi: true});
    setAiOn(true);
    const r = await window.crewsync.quality.mergeAi(id, from);
    addSpend(r.costUSD);
    setBusy(false);
    // Closed while the AI was working: the answer is dropped.
    if (r.ok) setM(now => (now ? r : null));
    else setError(r.error ?? 'Your AI could not merge it');
  };
  const save = async () => {
    const r = await window.crewsync.quality.mergeSave(id);
    if (!r.ok) return setError(r.error ?? 'Could not save it');
    setM(null);
    onSaved();
  };

  return (
    <>
      <Button label="Merge both" size="sm" variant="primary" onClick={() => void open()} />
      <Dialog isOpen={!!m} onOpenChange={o => !o && close()} width={900} padding={6} purpose="form">
        {m && (
          <VStack gap={4}>
            <Heading level={3}>{m.path ? `Merge ${m.path}` : 'Merge both versions'}</Heading>
            {isOff && (
              <>
                <Text color="secondary">The merge helper is turned off. Its switch is in the Project health tab.</Text>
                <HStack gap={2}>
                  <Button label="Turn it on" variant="primary" onClick={() => void window.crewsync.quality.set({merge: true}).then(open)} />
                  <Button label="Close" onClick={close} />
                </HStack>
              </>
            )}
            {!m.ok && (
              <>
                <Text>{m.error}</Text>
                <HStack gap={2}>
                  <Button label="Close" onClick={close} />
                </HStack>
              </>
            )}
            {!!m.clashes && (
              <>
                <Text>
                  You and {from} changed the same lines in {m.clashes === 1 ? 'one place' : `${m.clashes} places`}. The rest fits together by itself.
                </Text>
                <Text color="secondary">
                  {m.tooBig
                    ? 'This file is too long for your AI to merge. Pick one version, or edit the file yourself.'
                    : "Your AI can write those lines so both changes work. It gets only this file, can't run or edit anything, and uses your own AI plan. You see the result before anything is saved."}
                </Text>
                {busy && <Text color="secondary">Your AI is merging…</Text>}
                {error && <Text color="secondary">{error}</Text>}
                <HStack gap={2}>
                  {!m.tooBig && <Button label={aiOn ? 'Merge with my AI' : 'Allow it and merge with my AI'} variant="primary" isDisabled={busy} onClick={() => void askAi()} />}
                  <Button label="Decide later" variant="ghost" onClick={close} />
                </HStack>
              </>
            )}
            {m.patch !== undefined && (
              <>
                <Text color="secondary">
                  {m.byAi
                    ? `Your AI wrote the lines you both changed; everything else is as you and ${from} wrote it. Check it before saving.`
                    : `Your changes and ${from}'s are in different places, so they fit together without an AI.`}{' '}
                  Lines with + come into your file, lines with - go.
                </Text>
                {m.warning && <Banner status="warning" title={m.warning} collapsible={false} />}
                {m.patch ? <CodeBlock code={m.patch} isDiff title={m.path} maxHeight={440} hasLineNumbers={false} /> : <Text>The result is the same as your version.</Text>}
                {error && <Text color="secondary">{error}</Text>}
                <Text type="supporting" color="secondary">
                  Your version is kept in a restore point. The merged file then goes to your crew.
                </Text>
                <HStack gap={2}>
                  <Button label="Save the merged file" variant="primary" onClick={() => void save()} />
                  <Button label="Don't save" onClick={close} />
                </HStack>
              </>
            )}
          </VStack>
        )}
      </Dialog>
    </>
  );
}
