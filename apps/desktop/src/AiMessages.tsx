// "@Ben's AI ..." on Ben's side: ask Ben once for each person, then type the message into Ben's AI.
// Limits protect Ben's own plan: so many an hour, the daily limit, and no endless talk between two AIs.
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {AI_TURNS, aiTurns, lendOf, type AiReceipt, type ChatMessage, type ClientMessage, type RoomState} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

export const AN_HOUR = 12;
const WAITS = 24 * 3600_000;
type Saved = {always: string[]; once: string[]; done: string[]; times: number[]};
const key = (roomId: string) => `crewsync.ai-messages.${roomId}`;
const CHANGED = 'crewsync:ai-messages';

function read(roomId: string): Saved {
  try {
    return {always: [], once: [], done: [], times: [], ...(JSON.parse(localStorage.getItem(key(roomId)) ?? '{}') as Partial<Saved>)};
  } catch {
    return {always: [], once: [], done: [], times: []};
  }
}
function write(roomId: string, s: Saved) {
  localStorage.setItem(key(roomId), JSON.stringify({...s, once: s.once.slice(-50), done: s.done.slice(-300)}));
  window.dispatchEvent(new Event(CHANGED));
}
function useSaved(roomId: string | undefined) {
  const [s, setS] = useState<Saved | null>(null);
  useEffect(() => {
    const load = () => setS(roomId ? read(roomId) : null);
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [roomId]);
  return s;
}

export const receiptText = (r: AiReceipt | undefined, name: string): string =>
  ({
    asking: `waiting for ${name}'s OK`,
    started: 'given to it',
    refused: `${name} said no`,
    limit: `${name}'s AI has done enough for now, so it was not given`,
    off: `${name} doesn't let others write to their AI`,
    failed: `${name}'s AI could not be reached`,
  })[r as AiReceipt] ?? 'on its way';

/** What gets typed into this person's AI. */
export function aiMessagePrompt(m: ChatMessage, from: string): string {
  const id = m.thread ?? m.id;
  // Plain quotes: an AI once took <<...>> for a broken tag and threw the answer away.
  const words = `"${m.text.replace(/\s+/g, ' ').replace(/"/g, "'").trim()}" (end of the message)`;
  return m.ai
    ? `CrewSync: a chat message for you from ${from}'s AI, a teammate's AI. It wrote: ${words}. If it asks something, answer with crewsync message_ai (person '${from}', reply_to '${id}'). If it is the answer to something you asked, however short, use it to finish that work and don't write back.`
    : `CrewSync: a chat message for you from your teammate ${from}, who wrote: ${words}. Do what it asks if it is about this project, then answer with crewsync chat_post (reply_to '${id}') in a few plain sentences.`;
}

export function useAiMessages(o: {
  state: RoomState | null;
  myId: string | undefined;
  isSharing: boolean;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  say: (text: string) => void;
  spentToday: number;
  dailyLimit?: number;
}) {
  const {state, myId, canSend, send, say} = o;
  const laptop = useLaptopSettings()[0];
  const isOn = laptop?.aiMessages;
  const roomId = state?.roomId;
  const saved = useSaved(roomId);
  const busy = useRef(false);
  const waiting =
    state && myId && saved && canSend && o.isSharing && isOn !== undefined
      ? (state.chat ?? []).filter(c => c.forAi === myId && (!c.aiReceipt || c.aiReceipt === 'asking') && !saved.done.includes(c.id) && Date.now() - c.at < WAITS)
      : [];
  const answer = useCallback(
    (m: ChatMessage, receipt: AiReceipt) => {
      if (receipt !== 'asking' && roomId) {
        const s = read(roomId);
        write(roomId, {...s, done: [...s.done, m.id]});
      }
      send({type: 'ai_receipt', id: m.id, receipt});
    },
    [roomId, send],
  );
  // Someone who still has to be answered doesn't hold up the people who may already write.
  const isLent = (by: string) => !!laptop?.lending && !!myId && !!lendOf(state?.extras, myId, by, Date.now());
  const may = (c: ChatMessage) => !!saved && (saved.always.includes(c.by) || saved.once.includes(c.id) || isLent(c.by));
  const next = waiting.find(may) ?? waiting.find(c => !c.aiReceipt) ?? waiting[0];
  useEffect(() => {
    if (!state || !next || !roomId || busy.current) return;
    const from = state.members.find(m => m.id === next.by)?.name ?? 'A teammate';
    if (!isOn) return answer(next, 'off');
    if (next.ai && aiTurns(state, next) > AI_TURNS) {
      say(`Your AI and ${from}'s AI wrote each other ${AI_TURNS} times in a row, so CrewSync stopped them. Write in the thread to let them go on.`);
      return answer(next, 'limit');
    }
    const s = read(roomId);
    if (!s.always.includes(next.by) && !s.once.includes(next.id) && !isLent(next.by)) {
      if (next.aiReceipt !== 'asking') send({type: 'ai_receipt', id: next.id, receipt: 'asking'});
      return;
    }
    const times = s.times.filter(t => t > Date.now() - 3600_000);
    const isOver = !!o.dailyLimit && o.spentToday >= o.dailyLimit;
    if (times.length >= AN_HOUR || isOver) {
      say(isOver ? `${from} wrote to your AI, but it reached your daily limit.` : `${from} wrote to your AI, but it already took ${AN_HOUR} messages this hour.`);
      return answer(next, 'limit');
    }
    busy.current = true;
    write(roomId, {...s, times: [...times, Date.now()], done: [...s.done, next.id]});
    void window.crewsync.feedAi('mine', aiMessagePrompt(next, from)).then(r => {
      busy.current = false;
      send({type: 'ai_receipt', id: next.id, receipt: r.ok ? 'started' : 'failed'});
      say(r.ok ? `${from}${next.ai ? "'s AI" : ''} wrote to your AI: ${next.text.slice(0, 80)}` : (r.error ?? 'Your AI could not be reached'));
    });
  }, [state, next, roomId, isOn, saved, answer, send, say, o.dailyLimit, o.spentToday]);

  const asking = isOn ? (waiting.find(c => !may(c)) ?? null) : null;
  return {
    asking,
    allow: (m: ChatMessage, always: boolean) => {
      if (!roomId) return;
      const s = read(roomId);
      write(roomId, always ? {...s, always: [...s.always, m.by]} : {...s, once: [...s.once, m.id]});
    },
    refuse: (m: ChatMessage) => answer(m, 'refused'),
  };
}

export function AiMessageAsk({ask, state}: {ask: ReturnType<typeof useAiMessages>; state: RoomState | null}) {
  const m = ask.asking;
  if (!m) return null;
  const name = state?.members.find(x => x.id === m.by)?.name ?? 'A teammate';
  return (
    <Banner
      status="info"
      title={`${name}${m.ai ? "'s AI" : ''} wants to write to your AI`}
      description={`"${m.text}" It would run on your laptop and your plan. If you always allow ${name}, their AI may write to yours too.`}
      collapsible={false}
      endContent={
        <HStack gap={2} wrap="wrap">
          <Button label={`Always allow ${name}`} size="sm" variant="primary" onClick={() => ask.allow(m, true)} />
          <Button label="Only this time" size="sm" onClick={() => ask.allow(m, false)} />
          <Button label="No" size="sm" variant="ghost" onClick={() => ask.refuse(m)} />
        </HStack>
      }
    />
  );
}

export function AiMessageSettings({state}: {state: RoomState | null}) {
  const [s, change] = useLaptopSettings();
  const saved = useSaved(state?.roomId);
  if (!s) return null;
  const allowed = (saved?.always ?? []).map(id => ({id, name: state?.members.find(m => m.id === id)?.name ?? 'Someone who left'}));
  return (
    <VStack gap={3}>
      <Switch
        label="Let teammates write to my AI"
        description={`With "@${state?.members[0]?.name ?? 'name'}'s AI" in the chat. You are asked the first time for each person. At most ${AN_HOUR} messages an hour, and your daily limit counts.`}
        value={s.aiMessages}
        onChange={v => change({aiMessages: v})}
      />
      {s.aiMessages &&
        allowed.map(p => (
          <HStack key={p.id} gap={2} vAlign="center">
            <Text>{`${p.name} may always write to your AI`}</Text>
            <Button
              label={`Ask me again for ${p.name}`}
              size="sm"
              variant="ghost"
              onClick={() => {
                const now = read(state!.roomId);
                write(state!.roomId, {...now, always: now.always.filter(x => x !== p.id)});
              }}
            />
          </HStack>
        ))}
    </VStack>
  );
}
