// The room's goal and its date, and the quiet line when the crew reaches something.
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DateInput} from '@astryxdesign/core/DateInput';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {dayIn, endOfDay, goalView, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {dayLabel, myTimeZone, useNow, usePref} from './trackingPrefs';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};

/** "Fri 9 Jan, 3 days left", and the reader's own time when midnight falls elsewhere for them. */
function dateText(date: string, tz: string, daysLeft: number, isOver: boolean, reachedAt?: number) {
  const ends = endOfDay(date, tz);
  const left = reachedAt ? null : isOver ? 'the date has passed' : daysLeft <= 0 ? 'today' : daysLeft === 1 ? '1 day left' : `${daysLeft} days left`;
  const mine = reachedAt || endOfDay(date, myTimeZone()) === ends ? null : `ends ${new Date(ends).toLocaleString([], {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})} your time`;
  return [dayLabel(date), left, mine].filter(Boolean).join(' · ');
}

/** The goal with its progress. Everyone sees it; the host can change it. Without a goal, only the host sees a way to set one. */
export function GoalCard({state, myId, canSend, send, isQuiet}: Props & {isQuiet?: boolean}) {
  const now = useNow();
  const [nudges] = usePref('nudges');
  const [isEditing, setIsEditing] = useState(false);
  const goal = state.goal;
  const v = goalView(state, now);
  const iHost = state.host === myId;
  if (isQuiet && !goal) return null;
  if (!goal || !v) {
    return (
      <VStack gap={2}>
        <Text color="secondary">{iHost ? 'No goal yet. Say what the crew is working towards, with a date if there is one.' : 'No goal yet. The host can set one.'}</Text>
        {iHost && (
          <HStack>
            <Button label="Set a goal" size="sm" variant="primary" isDisabled={!canSend} onClick={() => setIsEditing(true)} />
          </HStack>
        )}
        <GoalDialog isOpen={isEditing} onClose={() => setIsEditing(false)} state={state} send={send} />
      </VStack>
    );
  }
  const allDone = v.total > 0 && v.done === v.total;
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="start">
          <StackItem size="fill">
            <VStack gap={0.5}>
              <Text type="supporting" color="secondary">
                {goal.reachedAt ? `Goal reached ${dayLabel(dayIn(myTimeZone(), goal.reachedAt))}` : 'Our goal'}
              </Text>
              <Text weight="semibold">{goal.text}</Text>
              {goal.date && (
                <Text type="supporting" color="secondary">
                  {dateText(goal.date, goal.tz, v.daysLeft ?? 0, now >= (v.endsAt ?? Infinity), goal.reachedAt)}
                </Text>
              )}
            </VStack>
          </StackItem>
          {iHost && !isQuiet && (
            <HStack gap={2}>
              {!goal.reachedAt && <Button label="We reached it" size="sm" variant={allDone ? 'primary' : 'secondary'} isDisabled={!canSend} onClick={() => send({type: 'goal_reached'})} />}
              <Button label={goal.reachedAt ? 'Set a new goal' : 'Change'} size="sm" variant="ghost" isDisabled={!canSend} onClick={() => setIsEditing(true)} />
            </HStack>
          )}
        </HStack>
        {!goal.reachedAt && (
          <ProgressBar
            label="Finished board tasks"
            value={v.done}
            max={Math.max(1, v.total)}
            hasValueLabel
            formatValueLabel={() => (v.total ? `${v.done} of ${v.total}` : 'none yet')}
          />
        )}
        {nudges && v.nudge && <Text type="supporting">{v.nudge}</Text>}
        {allDone && !goal.reachedAt && (
          <Text type="supporting" color="secondary">
            {iHost ? 'Everything on the board is done. Is the goal reached?' : 'Everything on the board is done. The host can mark the goal as reached.'}
          </Text>
        )}
      </VStack>
      <GoalDialog isOpen={isEditing} onClose={() => setIsEditing(false)} state={state} send={send} />
    </Card>
  );
}

function GoalDialog({isOpen, onClose, state, send}: {isOpen: boolean; onClose: () => void; state: RoomState; send: Props['send']}) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={520} padding={6} purpose="form">
      {isOpen && <GoalForm onClose={onClose} state={state} send={send} />}
    </Dialog>
  );
}

function GoalForm({onClose, state, send}: {onClose: () => void; state: RoomState; send: Props['send']}) {
  const old = state.goal && !state.goal.reachedAt ? state.goal : undefined;
  const [text, setText] = useState(old?.text ?? '');
  const [date, setDate] = useState<string | undefined>(old?.date);
  const secret = looksSecret(text);
  const tz = myTimeZone();
  const zone = old && old.date === date ? old.tz : tz;
  return (
    <VStack gap={4}>
      <Heading level={3}>{old ? 'Change the goal' : 'Set a goal'}</Heading>
      <TextInput label="What are we working towards?" value={text} onChange={v => setText(v.slice(0, 300))} />
      <DateInput
        label="By when"
        isOptional
        hasClear
        description={`Until midnight at the end of that day, ${zone === tz ? 'your time' : 'where the goal was set'} (${zone.replace(/_/g, ' ')}). ${zone === tz ? 'Crew elsewhere also see it in theirs.' : 'Pick another date to use your own time.'}`}
        value={date as never}
        min={dayIn(tz, Date.now()) as never}
        weekStartsOn="mon"
        onChange={v => setDate(v)}
      />
      <Text type="supporting" color="secondary">
        Progress is the board: tasks and bugs that are open now or added later, and how many of them are done.
      </Text>
      {secret && <Text color="secondary">{`This looks like it contains ${secret}. Leave it out.`}</Text>}
      <HStack gap={2}>
        <Button
          label="Save goal"
          variant="primary"
          isDisabled={!text.trim() || !!secret}
          onClick={() => {
            // The same date keeps the time zone it was set in; a new date is in yours.
            if (send({type: 'goal_set', text, tz: zone, ...(date ? {date} : {})})) onClose();
          }}
        />
        {state.goal && (
          <Button
            label="Remove goal"
            onClick={() => {
              if (send({type: 'goal_clear'})) onClose();
            }}
          />
        )}
        <Button label="Cancel" variant="ghost" onClick={onClose} />
      </HStack>
    </VStack>
  );
}

// ---- milestones ----

const seenKey = (roomId: string) => `crewsync.milestone.${roomId}`;

/** The newest thing the crew reached this week, until you close it. No motion, no sound, no names. */
export function MilestoneBanner({state}: {state: RoomState}) {
  const now = useNow();
  const [shown] = usePref('milestones');
  const [seen, setSeen] = useState(() => Number(localStorage.getItem(seenKey(state.roomId)) ?? 0));
  const newest = state.milestones?.at(-1);
  if (!shown || !newest || newest.at <= seen || now - newest.at > 7 * 86_400_000) return null;
  const close = () => {
    localStorage.setItem(seenKey(state.roomId), String(newest.at));
    setSeen(newest.at);
  };
  return (
    <Banner
      key={newest.id}
      status="success"
      title={newest.text}
      description={newest.kind === 'goal' ? 'Well done, all of you.' : newest.kind === 'bugs' ? 'Nice and tidy.' : 'A steady pace. Days off are fine too.'}
      collapsible={false}
      isDismissable
      onDismiss={close}
    />
  );
}
