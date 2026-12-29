// Ask the expert: a question goes to the AI of whoever worked most on that part, and (on the other side)
// this person's AI answering teammates' questions, read-only and only when they switched it on.
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {TextArea} from '@astryxdesign/core/TextArea';
import {findExperts, redactSecrets, type ClientMessage, type RoomState, type TeamworkSettings} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {AUTO_LIMIT, autoKey} from './Together';

type Send = (m: ClientMessage) => boolean;

export default function AskPanel({state, myId, canSend, send}: {state: RoomState; myId: string; canSend: boolean; send: Send}) {
  const [question, setQuestion] = useState('');
  const [picked, setPicked] = useState('');
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? 'Someone'));
  const others = state.members.filter(m => m.id !== myId && !m.hasLeft);
  const answers = (id: string) => !!state.teamwork?.answering?.includes(id);
  const q = question.trim();
  const experts = q.length >= 3 ? findExperts(state, q, myId) : [];
  const people = [
    ...experts.map(e => ({id: e.id, why: e.why, isExpert: true})),
    ...others.filter(m => !experts.some(e => e.id === m.id)).map(m => ({id: m.id, why: 'Nothing in the room log links them to this', isExpert: false})),
  ];
  const best = people.find(p => p.isExpert && answers(p.id));
  const chosen = people.find(p => p.id === picked && answers(p.id)) ?? best;
  const secret = looksSecret(question);
  const all = [...(state.teamwork?.questions ?? [])].reverse();
  return (
    <VStack gap={4}>
      <Text color="secondary">
        Your question goes to the AI of whoever worked most on that part. It answers from their project files and only reads: it can't change or run anything.
        It uses their account, so it only works for people who allow it.
      </Text>
      <TextArea
        label="Your question"
        description="Name a file or a part of the project, so the right person is found."
        value={question}
        onChange={v => {
          setQuestion(v);
          setPicked('');
        }}
        rows={3}
        status={secret ? {type: 'error', message: `This looks like ${secret}. The room sees your question, so leave it out.`} : undefined}
      />
      {q.length >= 3 && (
        <RadioList label="Whose AI to ask" value={chosen?.id ?? ''} onChange={setPicked}>
          {people.map(p => (
            <RadioListItem
              key={p.id}
              value={p.id}
              isDisabled={!answers(p.id)}
              label={name(p.id)}
              description={`${p.isExpert ? `Knows this part: ${p.why}` : p.why}${answers(p.id) ? '' : ". Doesn't let teammates ask their AI"}`}
            />
          ))}
        </RadioList>
      )}
      {q.length >= 3 && !others.some(m => answers(m.id)) && <Text color="secondary">Nobody in the room lets teammates ask their AI yet. They can switch it on under Sharing.</Text>}
      <HStack gap={2}>
        <Button
          label={chosen ? `Ask ${name(chosen.id)}'s AI` : 'Ask'}
          variant="primary"
          isDisabled={!canSend || q.length < 3 || q.length > 1000 || !chosen || !!secret}
          onClick={() => {
            if (chosen && send({type: 'expert_ask', to: chosen.id, question: q, why: chosen.isExpert ? chosen.why : 'you picked them yourself'})) {
              setQuestion('');
              setPicked('');
            }
          }}
        />
      </HStack>
      {all.map(x => (
        <Card key={x.id} padding={4}>
          <VStack gap={2}>
            <Text weight="semibold">{x.question}</Text>
            <Text type="supporting" color="secondary">
              {`${name(x.from)} asked ${x.to === myId ? 'your' : `${name(x.to)}'s`} AI. Chosen because: ${x.why}`}
            </Text>
            {x.status === 'open' ? (
              <Text color="secondary">{state.members.find(m => m.id === x.to)?.online ? 'Waiting for the answer…' : `${name(x.to)} is offline. It is answered when they are back.`}</Text>
            ) : (
              <Text color={x.status === 'refused' ? 'secondary' : 'primary'}>{x.answer}</Text>
            )}
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}

/** What the room knows, for the AI that answers. No chat: that can hold private messages. */
function roomNotes(state: RoomState, myId: string): string {
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'Someone';
  const mine = state.log.filter(l => l.by === myId).slice(-40);
  return redactSecrets(
    [
      'Notes the crew wrote:',
      ...state.notes.slice(-30).map(n => `- ${n.text} (${name(n.by)})`),
      `What ${name(myId)} did last:`,
      ...mine.map(l => `- ${l.text}`),
    ].join('\n'),
  ).slice(0, 12_000);
}

/**
 * Answers questions for this person while they allow it: one at a time, counted in the same five an hour
 * as tasks from teammates, and inside the same daily limit.
 */
export function useExpertAnswers(
  state: RoomState | null,
  myId: string | undefined,
  room: {roomId: string; autoWorkLimit?: number; teamwork?: TeamworkSettings} | null | undefined,
  canSend: boolean,
  send: Send,
  say: (text: string) => void,
  spentToday: number,
  addSpend: (usd: number) => void,
) {
  const isBusy = useRef(false);
  const handled = useRef(new Set<string>());
  const [round, setRound] = useState(0);
  const isOn = !!room?.teamwork?.answers;
  const isListed = !!myId && !!state?.teamwork?.answering?.includes(myId);
  useEffect(() => {
    if (state && myId && room && canSend && isOn !== isListed) send({type: 'expert_open', on: isOn});
  }, [!!state, myId, room?.roomId, canSend, isOn, isListed, send]);

  useEffect(() => {
    if (!state || !myId || !room || !isOn || !canSend || isBusy.current) return;
    const q = state.teamwork?.questions?.find(x => x.to === myId && x.status === 'open' && x.at >= (room.teamwork?.answersSince ?? 0) && !handled.current.has(x.id));
    if (!q) return;
    handled.current.add(q.id);
    const asker = state.members.find(m => m.id === q.from)?.name ?? 'A teammate';
    const me = state.members.find(m => m.id === myId)?.name ?? 'this person';
    const key = autoKey(room.roomId);
    const saved = JSON.parse(localStorage.getItem(key) ?? '{"done":[],"times":[]}') as {done: string[]; times: number[]};
    saved.times = saved.times.filter(t => t > Date.now() - 3600_000);
    const left = room.autoWorkLimit ? room.autoWorkLimit - spentToday : Infinity;
    if (saved.times.length >= AUTO_LIMIT || left < 0.05) {
      send({type: 'expert_answer', id: q.id, refused: `${me}'s AI has reached its limit for ${left < 0.05 ? 'today' : 'this hour'}. Ask ${me} directly, or try later.`});
      say(`${asker} asked your AI something, but it has reached your limit.`);
      return;
    }
    saved.times.push(Date.now());
    localStorage.setItem(key, JSON.stringify(saved));
    isBusy.current = true;
    void window.crewsync.teamwork
      .answer({question: q.question, asker, me, room: roomNotes(state, myId), model: room.teamwork?.answersModel, budget: Math.min(0.5, left)})
      .then(r => {
        isBusy.current = false;
        addSpend(r.costUSD);
        send(r.ok && r.text ? {type: 'expert_answer', id: q.id, answer: r.text} : {type: 'expert_answer', id: q.id, refused: `${me}'s AI could not answer this one.`});
        say(r.ok ? `Your AI answered a question from ${asker} ($${r.costUSD.toFixed(2)}).` : `Your AI couldn't answer ${asker}'s question: ${r.error}`);
        setRound(n => n + 1);
      });
  }, [state, myId, room, isOn, canSend, send, say, spentToday, addSpend, round]);
}

const SIDE_KEY = 'crewsync.spend.answers';
/** What answering questions used today. Those runs are not part of the session totals the AI reports. */
export function useSideSpend(): [number, (usd: number) => void] {
  const read = () => {
    const s = JSON.parse(localStorage.getItem(SIDE_KEY) ?? 'null') as {day: string; total: number} | null;
    return s?.day === new Date().toDateString() ? s.total : 0;
  };
  const [spent, setSpent] = useState(read);
  const add = useCallback((usd: number) => {
    const total = read() + usd;
    localStorage.setItem(SIDE_KEY, JSON.stringify({day: new Date().toDateString(), total}));
    setSpent(total);
  }, []);
  return [spent, add];
}
