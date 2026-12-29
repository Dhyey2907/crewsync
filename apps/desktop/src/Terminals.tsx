// More terminals next to your first one. The first is the one your crew can watch and tasks are typed into;
// the others are only yours.
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Switch} from '@astryxdesign/core/Switch';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useLaptopSettings} from './Look';

export const MOST = 6;
export type Extra = {id: string; name: string};

export function useTerminals(show: (id: string) => void) {
  const [extra, setExtra] = useState<Extra[]>([]);
  const [count, setCount] = useState(1);
  const [isSplit, setIsSplit] = useState(false);
  const [closing, setClosing] = useState<Extra | null>(null);
  const [renaming, setRenaming] = useState<Extra | null>(null);
  const isOn = useLaptopSettings()[0]?.terminals !== false;
  const drop = (id: string) => {
    setExtra(l => l.filter(t => t.id !== id));
    if (extra.length <= 1) setIsSplit(false);
    show('mine');
    setClosing(null);
  };
  return {
    isOn,
    extra,
    isSplit: isSplit && extra.length > 0,
    canAdd: isOn && extra.length < MOST - 1,
    add: (name?: string) => {
      const n = count + 1;
      setCount(n);
      setExtra(l => [...l, {id: `extra-${n}`, name: name ?? `Terminal ${n}`}]);
      show(`extra-${n}`);
      return `extra-${n}`;
    },
    /** Closes every terminal with this name without asking (practice that is being stopped). */
    dropNamed: (name: string) => {
      const gone = extra.filter(t => t.name === name);
      if (!gone.length) return;
      setExtra(l => l.filter(t => t.name !== name));
      if (extra.length <= gone.length) setIsSplit(false);
      show('mine');
    },
    toggleSplit: () => setIsSplit(s => !s),
    /** Nothing running: closes at once. Otherwise it asks. */
    close: async (id: string) => {
      const t = extra.find(x => x.id === id);
      if (!t) return;
      if (await window.crewsync.terminalIsIdle(id)) drop(id);
      else setClosing(t);
    },
    rename: (id: string) => setRenaming(extra.find(x => x.id === id) ?? null),
    dialogs: (
      <>
        <Dialog isOpen={!!closing} onOpenChange={o => !o && setClosing(null)} width={420} padding={6}>
          <VStack gap={4}>
            <Heading level={3}>{`Close ${closing?.name ?? ''}?`}</Heading>
            <Text>Something is still running in it, and closing it stops that.</Text>
            <HStack gap={2}>
              <Button label="Stop and close" variant="destructive" onClick={() => closing && drop(closing.id)} />
              <Button label="Keep it open" onClick={() => setClosing(null)} />
            </HStack>
          </VStack>
        </Dialog>
        <Dialog isOpen={!!renaming} onOpenChange={o => !o && setRenaming(null)} width={380} padding={6}>
          {renaming && (
            <Rename
              name={renaming.name}
              onDone={name => {
                if (name) setExtra(l => l.map(t => (t.id === renaming.id ? {...t, name} : t)));
                setRenaming(null);
              }}
            />
          )}
        </Dialog>
      </>
    ),
  };
}

function Rename({name, onDone}: {name: string; onDone: (name: string | null) => void}) {
  const [text, setText] = useState(name);
  const save = () => onDone(text.trim().slice(0, 30) || null);
  return (
    <VStack gap={4}>
      <TextInput label="Terminal name" value={text} onChange={setText} onEnter={save} hasAutoFocus />
      <HStack gap={2}>
        <Button label="Rename" variant="primary" isDisabled={!text.trim()} onClick={save} />
        <Button label="Cancel" onClick={() => onDone(null)} />
      </HStack>
    </VStack>
  );
}

export function TerminalSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Switch
        label="Several terminals"
        description={`Up to ${MOST}, next to each other if you like. Your crew can only ever watch the first one.`}
        value={s.terminals}
        onChange={v => change({terminals: v})}
      />
      <Switch
        label="Starter prompt button"
        description="Copies a prompt for the start of an AI session: what CrewSync is, who is in the room and how to work with them."
        value={s.starterPrompt}
        onChange={v => change({starterPrompt: v})}
      />
      <Switch label="Prompts go to my clipboard" description="When your AI writes a prompt for you, it is copied, ready to paste. Nothing is sent." value={s.copyPrompts} onChange={v => change({copyPrompts: v})} />
    </VStack>
  );
}
