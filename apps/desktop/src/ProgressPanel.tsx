// The Progress tab: the goal, what the crew got done over time, the weekly AI usage report and milestones.
// Everything about time comes from the room's small daily totals, which the host switches on.
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {Dialog} from '@astryxdesign/core/Dialog';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {List, ListItem} from '@astryxdesign/core/List';
import {proportional, Table, type TableColumn} from '@astryxdesign/core/Table';
import {addDays, busiestFiles, dayIn, dayRange, usageReport, weekStart, type ClientMessage, type DayTotals, type RoomState, type Track} from '@crewsync/shared';
import {DATA_COLORS, DayColumns} from './Charts';
import {GoalCard} from './Goal';
import Scorecard from './Scorecard';
import {costText, dayLabel, myTimeZone, tokensText, useNow, usePref} from './trackingPrefs';

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};

const whole = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1));
const usageOf = (t: DayTotals) => {
  const all = Object.values(t.usage ?? {});
  return {tokens: all.reduce((n, u) => n + u.tokens, 0), cost: all.reduce((n, u) => n + (u.costUSD ?? 0), 0)};
};

export default function ProgressPanel(props: Props) {
  const {state} = props;
  const now = useNow();
  const [showMilestones] = usePref('milestones');
  const milestones = [...(state.milestones ?? [])].reverse().slice(0, 8);
  return (
    <VStack gap={8} padding={4}>
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          Goal
        </Heading>
        <GoalCard {...props} />
      </VStack>
      {state.track ? (
        <>
          <Stats track={state.track} now={now} />
          <WeeklyUsage {...props} track={state.track} now={now} />
        </>
      ) : (
        <TotalsOff {...props} />
      )}
      <Scorecard state={state} />
      {showMilestones && milestones.length > 0 && (
        <VStack gap={2}>
          <Heading level={3} accessibilityLevel={2}>
            Milestones
          </Heading>
          <List density="compact">
            {milestones.map(m => (
              <ListItem
                key={m.id}
                label={m.text}
                endContent={
                  <Text type="supporting" color="secondary">
                    {dayLabel(dayIn(myTimeZone(), m.at))}
                  </Text>
                }
              />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}

function TotalsOff({state, myId, canSend, send}: Props) {
  return (
    <VStack gap={2}>
      <Heading level={3} accessibilityLevel={2}>
        Over time
      </Heading>
      <Text color="secondary">
        The room can keep small daily totals for up to eight weeks: tasks and bugs finished, handoffs, and which files AIs edited most. They show charts here
        and make the weekly usage report possible. Nobody's AI usage is in it unless they choose that themselves.
      </Text>
      {state.host === myId ? (
        <HStack>
          <Button label="Keep daily totals" size="sm" isDisabled={!canSend} onClick={() => send({type: 'track', on: true, tz: myTimeZone()})} />
        </HStack>
      ) : (
        <Text color="secondary">The host can turn this on.</Text>
      )}
    </VStack>
  );
}

// ---- over time ----

function Tile({label, value, note}: {label: string; value: string; note?: string}) {
  return (
    <VStack gap={0.5}>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
      <Heading level={2} accessibilityLevel={3}>
        {value}
      </Heading>
      {note && (
        <Text type="supporting" color="secondary">
          {note}
        </Text>
      )}
    </VStack>
  );
}

function Stats({track, now}: {track: Track; now: number}) {
  const [span, setSpan] = useState<'14' | '56'>('14');
  const [as, setAs] = useState<'charts' | 'table'>('charts');
  const [unit, setUnit] = useState<'cost' | 'tokens'>('cost');
  const today = dayIn(track.tz, now);
  const days = dayRange(track, addDays(today, 1 - Number(span)), today);
  const sum = (f: (t: DayTotals) => number) => days.reduce((n, d) => n + f(d.totals), 0);
  const use = {tokens: sum(t => usageOf(t).tokens), cost: sum(t => usageOf(t).cost)};
  const files = busiestFiles(days);
  const active = days.filter(d => track.days[d.day]).length;
  const byCost = unit === 'cost' && use.cost > 0;
  const since = dayIn(track.tz, track.since);

  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Heading level={3} accessibilityLevel={2}>
          Over time
        </Heading>
        <StackItem size="fill" />
        <SegmentedControl label="Period" size="sm" value={span} onChange={v => setSpan(v as typeof span)}>
          <SegmentedControlItem value="14" label="2 weeks" />
          <SegmentedControlItem value="56" label="8 weeks" />
        </SegmentedControl>
        <SegmentedControl label="Show as" size="sm" value={as} onChange={v => setAs(v as typeof as)}>
          <SegmentedControlItem value="charts" label="Charts" />
          <SegmentedControlItem value="table" label="Table" />
        </SegmentedControl>
      </HStack>
      <Grid columns={{minWidth: 150, repeat: 'fit'}} gap={4}>
        <Tile label="Finished" value={whole(sum(t => (t.tasks ?? 0) + (t.bugs ?? 0)))} note={`${whole(sum(t => t.tasks ?? 0))} tasks, ${whole(sum(t => t.bugs ?? 0))} bugs`} />
        <Tile label="Handoffs" value={whole(sum(t => t.handoffs ?? 0))} />
        <Tile label="AI usage" value={use.cost ? costText(use.cost) : tokensText(use.tokens)} note={use.cost ? `${tokensText(use.tokens)} tokens` : 'tokens'} />
        <Tile label="Days with work" value={`${active} of ${days.length}`} />
      </Grid>
      {as === 'charts' ? (
        <Grid columns={{minWidth: 380, max: 2, repeat: 'fit'}} gap={4}>
          <Card padding={4}>
            <DayColumns
              title="Finished"
              series={[
                {name: 'Tasks', color: DATA_COLORS.first},
                {name: 'Bugs', color: DATA_COLORS.second},
              ]}
              days={days.map(d => ({day: d.day, values: [d.totals.tasks ?? 0, d.totals.bugs ?? 0]}))}
              format={whole}
            />
          </Card>
          <Card padding={4}>
            <DayColumns title="Handoffs" series={[{name: 'Handoffs', color: DATA_COLORS.first}]} days={days.map(d => ({day: d.day, values: [d.totals.handoffs ?? 0]}))} format={whole} />
          </Card>
          <Card padding={4}>
            <VStack gap={2}>
              <DayColumns
                title={byCost ? 'AI usage in dollars' : 'AI usage in tokens'}
                series={[{name: 'AI usage', color: DATA_COLORS.first}]}
                days={days.map(d => ({day: d.day, values: [byCost ? usageOf(d.totals).cost : usageOf(d.totals).tokens]}))}
                format={byCost ? costText : tokensText}
                least={byCost ? 1 : 1000}
              />
              {use.cost > 0 && (
                <HStack>
                  <SegmentedControl label="AI usage in" size="sm" value={unit} onChange={v => setUnit(v as typeof unit)}>
                    <SegmentedControlItem value="cost" label="Dollars" />
                    <SegmentedControlItem value="tokens" label="Tokens" />
                  </SegmentedControl>
                </HStack>
              )}
            </VStack>
          </Card>
          <Card padding={4}>
            <VStack gap={2}>
              <Text weight="semibold">Busiest files</Text>
              {files.length === 0 && (
                <Text type="supporting" color="secondary">
                  No edits by AIs yet.
                </Text>
              )}
              {files.map(f => (
                <ProgressBar key={f.path} label={f.path} value={f.edits} max={files[0].edits} variant="neutral" hasValueLabel formatValueLabel={n => `${n} ${n === 1 ? 'edit' : 'edits'}`} />
              ))}
            </VStack>
          </Card>
        </Grid>
      ) : (
        <DayTable days={days.filter(d => track.days[d.day]).reverse()} />
      )}
      <Text type="supporting" color="secondary">
        {`Counted since ${dayLabel(since)}; days run midnight to midnight in ${track.tz.replace(/_/g, ' ')}. AI usage is only of people who share theirs. Files count edits by AIs, not by hand, and only the five busiest per day are kept.`}
      </Text>
    </VStack>
  );
}

type DayRow = {day: string; label: string; tasks: number; bugs: number; handoffs: number; tokens: string; cost: string; files: string};
const dayColumns: TableColumn<DayRow>[] = [
  {key: 'label', header: 'Day'},
  {key: 'tasks', header: 'Tasks', align: 'end'},
  {key: 'bugs', header: 'Bugs', align: 'end'},
  {key: 'handoffs', header: 'Handoffs', align: 'end'},
  {key: 'tokens', header: 'Tokens', align: 'end'},
  {key: 'cost', header: 'Cost', align: 'end'},
  {key: 'files', header: 'Busiest file', width: proportional(3)},
];

function DayTable({days}: {days: Array<{day: string; totals: DayTotals}>}) {
  const rows: DayRow[] = days.map(({day, totals}) => {
    const u = usageOf(totals);
    return {
      day,
      label: dayLabel(day),
      tasks: totals.tasks ?? 0,
      bugs: totals.bugs ?? 0,
      handoffs: totals.handoffs ?? 0,
      tokens: tokensText(u.tokens),
      cost: costText(u.cost),
      files: busiestFiles([{totals}], 1)[0]?.path ?? '',
    };
  });
  return <Table data={rows} columns={dayColumns} idKey="day" density="compact" />;
}

// ---- weekly usage ----

type UsageLine = {id: string; name: string; tokens: string; cost: string; on: string};

function WeeklyUsage({state, myId, canSend, send, track, now}: Props & {track: Track; now: number}) {
  const [week, setWeek] = useState<'this' | 'last'>('this');
  const today = dayIn(track.tz, now);
  const from = addDays(weekStart(today), week === 'this' ? 0 : -7);
  const to = addDays(from, 6);
  const r = usageReport(state, from, to);
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const rows: UsageLine[] = r.rows.map(x => ({
    id: x.id,
    name: name(x.id),
    tokens: tokensText(x.tokens),
    cost: x.costUSD === undefined ? 'not reported' : costText(x.costUSD),
    on: x.on.map(o => o.task).join(', ') || (x.tokens ? '' : 'Nothing this week'),
  }));
  const columns: TableColumn<UsageLine>[] = [
    {key: 'name', header: 'Who'},
    {key: 'tokens', header: 'Tokens', align: 'end'},
    {key: 'cost', header: 'Cost', align: 'end'},
    {key: 'on', header: 'Mostly on', width: proportional(2)},
  ];
  return (
    <VStack gap={3}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Heading level={3} accessibilityLevel={2}>
          Weekly AI usage
        </Heading>
        <Text type="supporting" color="secondary">{`${dayLabel(from)} to ${dayLabel(to)}`}</Text>
        <StackItem size="fill" />
        <SegmentedControl label="Week" size="sm" value={week} onChange={v => setWeek(v as typeof week)}>
          <SegmentedControlItem value="this" label="This week" />
          <SegmentedControlItem value="last" label="Last week" />
        </SegmentedControl>
      </HStack>
      <ShareUsageSwitch state={state} myId={myId} canSend={canSend} send={send} />
      {rows.length > 0 ? (
        <VStack gap={2}>
          <Table data={rows} columns={columns} idKey="id" density="compact" />
          <Text>
            {`Together: ${r.costUSD !== undefined ? `${costText(r.costUSD)}, ` : ''}${tokensText(r.tokens)} tokens.`}
            {r.costUSD !== undefined && rows.length > 1 ? ` Shared evenly between ${rows.length} people that is ${costText(r.costUSD / rows.length)} each.` : ''}
          </Text>
        </VStack>
      ) : (
        <Text color="secondary">Nobody shares their AI usage in the report yet.</Text>
      )}
      <Text type="supporting" color="secondary">
        {[
          r.notIn && rows.length ? `${r.notIn} ${r.notIn === 1 ? 'person is' : 'people are'} not in this report.` : '',
          "Costs are Claude Code's own estimate at pay-as-you-go prices, not a bill: on a monthly plan you may have paid nothing extra.",
          'Not counted: the cost of the last answer in each session (Claude Code reports it an answer late), AI used outside this project or before someone started sharing, @ai questions, Split work and kick-off plans, and AIs other than Claude Code.',
        ]
          .filter(Boolean)
          .join(' ')}
      </Text>
    </VStack>
  );
}

function ShareUsageSwitch({state, myId, canSend, send}: Props) {
  return (
    <Switch
      label="Include my AI usage"
      description={
        state.track
          ? 'Your crew sees what your AI used per day and on which task, from now on. Turning it off takes your figures out again. Off by default. The running total on your card is separate.'
          : 'Your crew would see what your AI used per day and on which task. Needs daily totals, which the host turns on. Off by default.'
      }
      value={!!state.track && Object.hasOwn(state.track.sharing, myId)}
      isDisabled={!canSend || !state.track}
      onChange={on => send({type: 'usage_share', on})}
    />
  );
}

// ---- switches ----

/** Every switch of these features in one place, in Room settings. */
export function TrackingSettings(props: Props) {
  const {state, myId, canSend, send} = props;
  const [kickoff, setKickoff] = usePref('kickoff');
  const [nudges, setNudges] = usePref('nudges');
  const [milestones, setMilestones] = usePref('milestones');
  const [isAsking, setIsAsking] = useState(false);
  const iHost = state.host === myId;
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Planning and progress
      </Text>
      <ShareUsageSwitch {...props} />
      <Switch
        label="Keep daily totals for this room"
        description={`Finished tasks, handoffs and busiest files per day, for up to eight weeks, seen by everyone in the room. ${iHost ? 'Turning it off erases them.' : 'Only the host can change this.'}`}
        value={!!state.track}
        isDisabled={!canSend || !iHost}
        onChange={on => (on ? send({type: 'track', on, tz: myTimeZone()}) : setIsAsking(true))}
      />
      <Switch label="Kick-off and room templates" description="Offer a plan from your AI or a template when a project starts. Your AI is only asked when you press the button." value={kickoff} onChange={setKickoff} />
      <Switch label="Goal nudges" description="A line under the goal when it is slipping. Only on this laptop." value={nudges} onChange={setNudges} />
      <Switch label="Milestones" description="A quiet line when the crew reaches the goal, clears the bug list or works several days in a row. Only on this laptop." value={milestones} onChange={setMilestones} />
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking} width={420} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Turn off daily totals?</Heading>
          <Text color="secondary">The charts and the usage report are erased for everyone in the room. This can't be undone.</Text>
          <HStack gap={2}>
            <Button
              label="Turn off and erase"
              variant="destructive"
              onClick={() => {
                send({type: 'track', on: false, tz: myTimeZone()});
                setIsAsking(false);
              }}
            />
            <Button label="Keep them" onClick={() => setIsAsking(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
