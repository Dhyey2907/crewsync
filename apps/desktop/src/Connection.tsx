// The connection check: it runs when you open it, and says whose side a problem is on.
import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Heading, Text} from '@astryxdesign/core/Text';
import type {RoomState} from '@crewsync/shared';
import type {Reach} from '../electron/doctor';
import {ago, connectionVerdict} from './connectionVerdict';

type Tone = 'success' | 'warning' | 'error' | 'neutral';
function Line({tone, label, text}: {tone: Tone; label: string; text: string}) {
  return (
    <HStack gap={3} vAlign="center">
      <StatusDot variant={tone} label={text} />
      <StackItem size="fill">
        <Text>{label}</Text>
      </StackItem>
      <Text color="secondary">{text}</Text>
    </HStack>
  );
}

export function ConnectionDialog(o: {isOpen: boolean; onClose: () => void; status: string; statusText: string; relay: string | null; state: RoomState | null; myId: string | undefined}) {
  const [reach, setReach] = useState<Reach | null>(null);
  const check = () => {
    setReach(null);
    void window.crewsync.reach(o.relay).then(setReach);
  };
  useEffect(() => {
    if (o.isOpen) check();
  }, [o.isOpen]);
  const friends = (o.state?.members ?? []).filter(m => m.id !== o.myId && !m.hasLeft);
  const isConnected = o.status === 'connected';
  const verdict = reach && connectionVerdict(reach, isConnected, friends);
  return (
    <Dialog isOpen={o.isOpen} onOpenChange={x => !x && o.onClose()} width={520} padding={6}>
      <VStack gap={5}>
        <VStack gap={1}>
          <Heading level={3}>{verdict?.title ?? 'Checking the connection…'}</Heading>
          <Text color="secondary">{verdict?.text ?? 'This takes a few seconds.'}</Text>
        </VStack>
        {reach && (
          <VStack gap={3}>
            <Line tone={reach.internet ? 'success' : 'error'} label="Your internet" text={reach.internet ? 'Works' : 'Not reached'} />
            <Line tone={reach.relay ? 'success' : 'error'} label="The relay" text={reach.relay ? `Answers in ${reach.ms} ms` : 'No answer'} />
            <Line tone={isConnected ? 'success' : 'warning'} label="This room" text={o.statusText} />
            {/* Without a connection of your own you can't know about the others. */}
            {friends.map(f => (
              <Line key={f.id} tone={!isConnected ? 'neutral' : f.online ? 'success' : 'warning'} label={f.name} text={!isConnected ? 'Not known now' : f.online ? 'Connected' : `Last here ${ago(Date.now() - f.lastSeen)}`} />
            ))}
          </VStack>
        )}
        <HStack gap={2}>
          <Button label="Check again" isDisabled={!reach} onClick={check} />
          <Button label="Close" variant="ghost" onClick={o.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
