// Lend your AI to a friend for a while (theirs hit its limit, say). It keeps running here, on your laptop and your
// plan: they only get to write to it without you being asked each time. No login is ever shared.
// Also the note that says someone's AI keeps failing at the same thing.
import {useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {lendOf, LEND_MINUTES, type ClientMessage, type RoomState} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};
const LABELS: Record<number, string> = {30: '30 minutes', 60: '1 hour', 120: '2 hours'};

function useMinute() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
const left = (until: number, now: number) => `${Math.max(1, Math.round((until - now) / 60_000))} min left`;

export default function LendPanel({state, myId, canSend, send}: Props) {
  useMinute();
  const now = Date.now();
  const [minutes, setMinutes] = useState('60');
  const [asked, setAsked] = useState<string[]>([]);
  const others = state.members.filter(m => m.id !== myId && !m.hasLeft);
  if (!others.length) return <Text color="secondary">Once a friend joins, you can lend them your AI here, or borrow theirs.</Text>;
  return (
    <VStack gap={4}>
      <Text color="secondary">
        When a friend's AI has hit its limit, yours can work for them. It runs on your laptop and uses your plan. They write to it from CrewSync, you see everything in your terminal, and you can stop at any moment. Your daily limit still counts.
      </Text>
      <Selector label="Lend for" value={minutes} onChange={v => setMinutes(v ?? '60')} options={LEND_MINUTES.map(m => ({value: String(m), label: LABELS[m]}))} />
      <List hasDividers>
        {others.map(m => {
          const given = lendOf(state.extras, myId, m.id, now);
          const got = lendOf(state.extras, m.id, myId, now);
          return (
            <ListItem
              key={m.id}
              label={<Text weight="semibold">{m.name}</Text>}
              description={
                <Text type="supporting" color="secondary">
                  {[given && `Your AI works for ${m.name}, ${left(given.until, now)}`, got && `You can use ${m.name}'s AI, ${left(got.until, now)}. Pick it under "Send to".`].filter(Boolean).join('. ') || (m.online ? 'Online' : 'Offline')}
                </Text>
              }
              endContent={
                <HStack gap={2}>
                  {got ? (
                    <Button label={`Give ${m.name}'s AI back`} size="sm" isDisabled={!canSend} onClick={() => send({type: 'lend_stop', id: got.id})} />
                  ) : (
                    <Button
                      label={asked.includes(m.id) ? 'Asked' : 'Ask to borrow'}
                      size="sm"
                      variant="ghost"
                      isDisabled={!canSend || asked.includes(m.id)}
                      onClick={() => send({type: 'chat', to: m.id, text: 'Can I borrow your AI for a while? You can lend it under Teamwork, Borrow an AI.'}) && setAsked([...asked, m.id])}
                    />
                  )}
                  {given ? (
                    <Button label="Stop lending" size="sm" variant="primary" isDisabled={!canSend} onClick={() => send({type: 'lend_stop', id: given.id})} />
                  ) : (
                    <Button label={`Lend to ${m.name}`} size="sm" isDisabled={!canSend} onClick={() => send({type: 'lend_start', to: m.id, minutes: Number(minutes)})} />
                  )}
                </HStack>
              }
            />
          );
        })}
      </List>
    </VStack>
  );
}

/** Always in sight while my AI is lent, and when an AI in the room is stuck. */
export function LendAndStuckNotices({state, myId, canSend, send}: Props) {
  const now = useMinute();
  const [s] = useLaptopSettings();
  const [closed, setClosed] = useState<string[]>([]);
  if (!s) return null;
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'a friend';
  const lent = s.lending ? (state.extras?.lends ?? []).filter(l => l.from === myId && l.until > now) : [];
  const stuck = s.stuckAlarm ? state.members.filter(m => m.stuck && !m.hasLeft && m.online && !closed.includes(`${m.id}${m.stuck.at}`)) : [];
  const helpers = state.members.filter(m => m.id !== myId && m.online && !m.hasLeft);
  if (!lent.length && !stuck.length) return null;
  return (
    <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
      {lent.map(l => (
        <Banner
          key={l.id}
          status="info"
          title={`Your AI is lent to ${name(l.to)}`}
          description={`${left(l.until, now)}. What ${name(l.to)} writes to it runs on your laptop and your plan.`}
          collapsible={false}
          endContent={<Button label="Take it back" size="sm" isDisabled={!canSend} onClick={() => send({type: 'lend_stop', id: l.id})} />}
        />
      ))}
      {stuck.map(m => {
        const mine = m.id === myId;
        const close = () => setClosed(c => [...c, `${m.id}${m.stuck!.at}`]);
        return (
          <Banner
            key={m.id}
            status="warning"
            title={mine ? 'Your AI looks stuck' : `${m.name}'s AI looks stuck`}
            description={m.stuck!.text}
            collapsible={false}
            endContent={
              <HStack gap={2} wrap="wrap">
                {mine
                  ? helpers.slice(0, 3).map(h => (
                      <Button
                        key={h.id}
                        label={`Ask ${h.name}'s AI`}
                        size="sm"
                        isDisabled={!canSend}
                        onClick={() => send({type: 'chat', forAi: h.id, text: `My AI is stuck: ${m.stuck!.text}. Do you know why this happens in this project, and what to try?`}) && close()}
                      />
                    ))
                  : <Button label="Offer help" size="sm" isDisabled={!canSend} onClick={() => send({type: 'chat', to: m.id, text: `Your AI looks stuck (${m.stuck!.text}). Shall I take a look?`}) && close()} />}
                <Button label="Hide" size="sm" variant="ghost" onClick={() => (mine && send({type: 'ai_unstuck'}), close())} />
              </HStack>
            }
          />
        );
      })}
    </VStack>
  );
}
