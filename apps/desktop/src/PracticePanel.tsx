// Practice mode: let your AI try something on a copy. You look at what it changed and take over what you like.
import {every} from './lowPower';
import {useCallback, useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import type {RoomState} from '@crewsync/shared';
import type {PracticeView} from '../electron/practice';
import {claimedByOther} from './EditorPane';

const KIND = {new: 'New file', changed: 'Changed', gone: 'Removed'};

export default function PracticePanel({openTerminal, closeTerminals, canOpen, state, myId}: {openTerminal: () => string; closeTerminals: () => void; canOpen: boolean; state: RoomState | null; myId: string | undefined}) {
  // A file someone is working on stays theirs, like in the editor.
  const heldBy = (path: string) => claimedByOther(state, path, myId)?.name;
  const [view, setView] = useState<PracticeView | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [looking, setLooking] = useState<{path: string; patch: string | null} | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const load = useCallback(() => window.crewsync.practice.view().then(setView), []);
  const on = !!view?.on;
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (!on) return;
    const stop = every(3000, () => void load());
    return () => stop();
  }, [on, load]);

  const startAi = async (folder: string) => {
    const r = await window.crewsync.practice.startAi(openTerminal(), folder);
    if (!r.ok) setSaid(r.error ?? 'Your AI could not be started');
  };
  const start = async () => {
    setBusy(true);
    setSaid(null);
    const r = await window.crewsync.practice.start();
    const v = await window.crewsync.practice.view();
    setView(v);
    setBusy(false);
    if (!r.ok) return setSaid(r.error ?? 'The copy could not be made');
    if (canOpen && v.folder) void startAi(v.folder);
  };
  const accept = async () => {
    const r = await window.crewsync.practice.accept(ticked);
    setSaid(r.ok ? `${r.count === 1 ? '1 file is' : `${r.count} files are`} in your project now. Undo and look back can put the old ones back.` : (r.error ?? 'That did not work'));
    setTicked([]);
    void load();
  };
  const stop = async () => {
    setIsStopping(false);
    closeTerminals(); // a terminal left open in the copy would hold its folder
    const r = await window.crewsync.practice.stop();
    setSaid(r.ok ? 'The copy is gone. Your project is as it was.' : (r.error ?? 'That did not work'));
    void load();
  };

  if (!view) return null;
  const clashes = view.changes.filter(c => c.clash && ticked.includes(c.path)).length;
  return (
    <VStack gap={4}>
      {!on ? (
        <>
          <Text color="secondary">Your AI works on a copy of this project, in its own terminal. Your files stay as they are, and your crew sees nothing of it, until you accept a change.</Text>
          <Text type="supporting" color="secondary">Secrets and files in .gitignore are not copied, so installed packages are missing there. Your AI can install them in the copy.</Text>
          <HStack>
            <Button label={busy ? 'Copying…' : 'Start practising'} variant="primary" isDisabled={busy} onClick={() => void start()} />
          </HStack>
        </>
      ) : (
        <>
          <HStack gap={2} wrap="wrap">
            {canOpen && <Button label="Open my AI in the copy" size="sm" onClick={() => void startAi(view.folder!)} />}
            <Button label="Stop practising" size="sm" variant="ghost" onClick={() => (view.changes.length ? setIsStopping(true) : void stop())} />
          </HStack>
          {!view.changes.length && <Text color="secondary">Nothing changed in the copy yet.</Text>}
          {view.changes.length > 0 && (
            <>
              <CheckboxList label="Changes in the copy" value={ticked} onChange={setTicked}>
                {view.changes.map(c => (
                  <CheckboxListItem key={c.path} value={c.path} label={c.path} description={heldBy(c.path) ? `${heldBy(c.path)} is working on this file. You can look, and accept it once they are done.` : c.clash ? `${KIND[c.kind]}. Your own file changed too since the copy was made: look first.` : KIND[c.kind]} />
                ))}
              </CheckboxList>
              <HStack gap={2} wrap="wrap">
                <Button label={ticked.length ? `Accept ${ticked.length}` : 'Accept'} size="sm" variant="primary" isDisabled={!ticked.length || ticked.some(heldBy)} onClick={() => void accept()} />
                <Button label="Tick all" size="sm" onClick={() => setTicked(view.changes.filter(c => !c.clash && !heldBy(c.path)).map(c => c.path))} />
                <Button
                  label="Look at it"
                  size="sm"
                  isDisabled={ticked.length !== 1}
                  tooltip={ticked.length === 1 ? undefined : 'Tick one file to see its changes'}
                  onClick={() => void window.crewsync.practice.patch(ticked[0]).then(patch => setLooking({path: ticked[0], patch}))}
                />
              </HStack>
              {clashes > 0 && <Text type="supporting" color="secondary">{`Accepting replaces ${clashes === 1 ? 'a file' : `${clashes} files`} you changed in the meantime. The old version is kept.`}</Text>}
            </>
          )}
        </>
      )}
      {said && (
        <StackItem style={{overflowWrap: 'anywhere'}}>
          <Text type="supporting" color="secondary">{said}</Text>
        </StackItem>
      )}
      <Dialog isOpen={!!looking} onOpenChange={o => !o && setLooking(null)} width={900} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>{looking?.path ?? ''}</Heading>
          {looking?.patch ? <CodeBlock code={looking.patch} isDiff title={looking.path} maxHeight={480} hasLineNumbers={false} /> : <Text>This is not a text file, so there is nothing to show line by line.</Text>}
          <HStack>
            <Button label="Close" onClick={() => setLooking(null)} />
          </HStack>
        </VStack>
      </Dialog>
      <Dialog isOpen={isStopping} onOpenChange={setIsStopping} width={440} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Throw the copy away?</Heading>
          <Text>{`${view.changes.length === 1 ? 'One change' : `${view.changes.length} changes`} you have not accepted would be lost.`}</Text>
          <HStack gap={2}>
            <Button label="Throw it away" variant="destructive" onClick={() => void stop()} />
            <Button label="Keep practising" onClick={() => setIsStopping(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
