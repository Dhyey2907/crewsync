// Teammates' terminals, live. Text size is yours to pick, each one can be dragged taller, and one can fill the window.
import {useState} from 'react';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Icon} from '@astryxdesign/core/Icon';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {ArrowsPointingInIcon, ArrowsPointingOutIcon, CommandLineIcon, MinusIcon, PlusIcon} from '@heroicons/react/24/outline';
import {systemName, type RoomState} from '@crewsync/shared';
import {PairAsk, PairTerminal, type usePair} from './PairMode';
import {LARGEST, letterSize, setLetterSize, SMALLEST, useLetterSize} from './theirSize';
import type {TermStore} from './useRoom';
import WatchTerminal from './WatchTerminal';

/** Smaller, larger, or by itself. The same for every teammate's terminal. */
function TextSize() {
  const picked = useLetterSize();
  const step = (by: number) => setLetterSize((letterSize() ?? 13) + by);
  return (
    <HStack gap={1} vAlign="center">
      <Button label="Smaller text" tooltip="Smaller text" isIconOnly size="sm" variant="ghost" icon={<Icon icon={MinusIcon} size="sm" />} isDisabled={picked !== null && picked <= SMALLEST} onClick={() => step(-1)} />
      <Button label="Larger text" tooltip="Larger text" isIconOnly size="sm" variant="ghost" icon={<Icon icon={PlusIcon} size="sm" />} isDisabled={picked !== null && picked >= LARGEST} onClick={() => step(1)} />
      {picked !== null && <Button label="Fit text" tooltip="Follow the width again" size="sm" variant="ghost" onClick={() => setLetterSize(null)} />}
    </HStack>
  );
}

export default function WatchGrid({state, sharers, terms, pair, onQuote}: {onQuote: (who: string, picked: string) => void; state: RoomState | null; sharers: string[]; terms: TermStore; pair: ReturnType<typeof usePair>}) {
  const [big, setBig] = useState<string | null>(null);
  const typesIn = pair.mine?.state === 'on' ? pair.mine.id : null;
  if (!sharers.length) {
    return (
      <EmptyState
        icon={<Icon icon={CommandLineIcon} size="lg" />}
        title="Nobody is sharing a terminal"
        description="When someone in the room starts their AI with sharing on, their terminal appears here live."
      />
    );
  }
  const member = (id: string) => state?.members.find(m => m.id === id);
  const name = (id: string) => member(id)?.name ?? id;
  const line = (id: string, isBig: boolean) => (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <Avatar name={name(id)} size="sm" tooltip={false} />
      <Text weight="semibold">{name(id)}</Text>
      <Text type="supporting" color="secondary">
        {[systemName(member(id)?.system), id === typesIn ? 'live, you can type here' : 'live, read-only'].filter(Boolean).join(' · ')}
      </Text>
      <StackItem size="fill" />
      <PairAsk id={id} name={name(id)} view={pair} />
      <TextSize />
      <Button
        label={isBig ? 'Back to the page' : `Make ${name(id)}'s terminal bigger`}
        tooltip={isBig ? 'Back to the page' : 'Fill the window'}
        isIconOnly
        size="sm"
        variant="ghost"
        icon={<Icon icon={isBig ? ArrowsPointingInIcon : ArrowsPointingOutIcon} size="sm" />}
        onClick={() => setBig(isBig ? null : id)}
      />
    </HStack>
  );
  const terminal = (id: string) => (id === typesIn ? <PairTerminal from={id} store={terms} /> : <WatchTerminal from={id} store={terms} onQuote={picked => (setBig(null), onQuote(name(id), picked))} />);
  const shownBig = big && sharers.includes(big) ? big : null;
  return (
    <>
      <Grid columns={{minWidth: 420, max: 2, repeat: 'fit'}} gap={3} align="start" style={{padding: 'var(--spacing-3)'}}>
        {sharers.map(id => (
          <Card key={id} padding={2} style={{height: 440, minHeight: 220, resize: 'vertical', overflow: 'hidden'}}>
            <VStack gap={2} height="100%">
              {line(id, false)}
              {shownBig !== id && terminal(id)}
            </VStack>
          </Card>
        ))}
      </Grid>
      {/* Escape belongs to their terminal while you type in it, so only the button closes this. */}
      <Dialog isOpen={!!shownBig} onOpenChange={o => !o && setBig(null)} variant="fullscreen" purpose="required" padding={3}>
        {shownBig && (
          <VStack gap={2} height="100%">
            {line(shownBig, true)}
            {terminal(shownBig)}
          </VStack>
        )}
      </Dialog>
    </>
  );
}
