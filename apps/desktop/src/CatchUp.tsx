// Catching up after being away, and carrying on with what someone who is gone left half done.
// Both come from the room's own log: no AI is used, so they also work when a laptop just died.
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {List, ListItem} from '@astryxdesign/core/List';
import {catchUp, type ClientMessage, type RoomState} from '@crewsync/shared';
import {leavingPrompt, type ToStart} from './StartTask';

const AWAY_MS = 10 * 60_000;
const GONE_MS = 60_000; // a short drop in someone's connection is not leaving
const when = (t: number) =>
  new Date(t).toLocaleString([], Date.now() - t > 20 * 3600_000 ? {weekday: 'short', hour: '2-digit', minute: '2-digit'} : {hour: '2-digit', minute: '2-digit'});

/** When you were last here, if that is more than ten minutes ago; null when there is nothing to catch up on. */
export function useAway(roomId: string | undefined, isConnected: boolean): [number | null, () => void] {
  const [since, setSince] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!roomId || !isConnected) return;
    let isGone = false;
    const here = () => {
      const now = Date.now();
      if (last.current && now - last.current > AWAY_MS) {
        const from = last.current;
        setSince(s => s ?? from); // an older summary not closed yet keeps its start
      }
      last.current = now;
      window.crewsync.teamwork.save({seen: {[roomId]: now}});
    };
    const tick = () => document.hasFocus() && here();
    void window.crewsync.teamwork.data().then(d => {
      if (isGone) return;
      last.current ??= d.seen[roomId] ?? null;
      here();
    });
    const t = setInterval(tick, 30_000);
    window.addEventListener('focus', here);
    return () => {
      isGone = true;
      clearInterval(t);
      window.removeEventListener('focus', here);
    };
  }, [roomId, isConnected]);
  useEffect(() => {
    last.current = null;
    setSince(null);
  }, [roomId]);
  return [since, useCallback(() => setSince(null), [])];
}

export function CatchUpCard({state, myId, since, onClose}: {state: RoomState; myId: string; since: number; onClose: () => void}) {
  const c = catchUp(state, myId, since);
  if (!c) return null;
  return (
    <VStack paddingInline={4} paddingBlockStart={4}>
      <Card padding={4}>
        <VStack gap={3}>
          <HStack gap={3} vAlign="center">
            <VStack gap={0.5}>
              <Text weight="semibold">While you were away</Text>
              <Text type="supporting" color="secondary">
                {`Since ${when(since)}, from the room's log.${c.hasGap ? ' The log is full, so the oldest part is missing.' : ''}`}
              </Text>
            </VStack>
            <StackItem size="fill" />
            <Button label="Got it" size="sm" onClick={onClose} />
          </HStack>
          <List density="compact">
            {c.groups.map(g => (
              <ListItem
                key={g.title}
                label={<Text weight="semibold">{g.title}</Text>}
                description={
                  <VStack gap={0.5}>
                    {g.items.map(i => (
                      <Text key={i}>{i}</Text>
                    ))}
                  </VStack>
                }
              />
            ))}
          </List>
        </VStack>
      </Card>
    </VStack>
  );
}

/** What people who are gone were in the middle of, with a way to carry on with it. */
export function LeavingCards(props: {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean; onStart: (t: ToStart) => void}) {
  const {state, myId} = props;
  const [hidden, setHidden] = useState<number[]>([]);
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const shown = Object.entries(state.teamwork?.leavings ?? {}).flatMap(([id, l]) => {
    const m = state.members.find(x => x.id === id);
    if (!m || id === myId || l.takenBy || hidden.includes(l.at)) return [];
    if (!m.hasLeft && (m.online || Date.now() - l.at < GONE_MS)) return [];
    return [{m, l}];
  });
  if (!shown.length) return null;
  return (
    <VStack gap={3} paddingInline={4} paddingBlockStart={4}>
      {shown.map(({m, l}) => (
        <Card key={m.id} padding={4}>
          <VStack gap={2}>
            <HStack gap={3} vAlign="center">
              <VStack gap={0.5}>
                <Text weight="semibold">{`${m.name} ${l.how === 'left' ? 'left' : 'went offline'} in the middle of "${l.task}"`}</Text>
                <Text type="supporting" color="secondary">
                  {`At ${when(l.at)}. This is what the room saw, so work that was never saved or shared is not in it.`}
                </Text>
              </VStack>
              <StackItem size="fill" />
              <Button
                label="Take this over"
                style={{flexShrink: 0}}
                size="sm"
                variant="primary"
                isDisabled={!props.canSend}
                onClick={() => {
                  if (!props.send({type: 'take_over', member: m.id})) return;
                  // After leaving for good, a pipeline step comes back as its own handoff, with what the step before gave.
                  if (!(l.pipeline && l.how === 'left')) props.onStart({title: l.task, about: `Left by ${m.name}`, prompt: leavingPrompt(l, m.name)});
                }}
              />
              <Button style={{flexShrink: 0}} label="Hide" size="sm" variant="ghost" onClick={() => setHidden([...hidden, l.at])} />
            </HStack>
            <Text>
              <Text weight="semibold">Done: </Text>
              {l.did.length ? l.did.join(', ') : 'Nothing the room saw yet'}
            </Text>
            <Text>
              <Text weight="semibold">Left: </Text>
              {l.next ? `When they got it: ${l.next}` : 'Nobody wrote down what was left. Check the files below.'}
            </Text>
            {l.files.length > 0 && (
              <Text type="code" color="secondary">
                {l.files.join(', ')}
              </Text>
            )}
            {!!state.backups?.[m.id] && !m.hasLeft && <Text color="secondary">Their last AI chat is kept too: see "Read their last chat" on this page.</Text>}
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}
