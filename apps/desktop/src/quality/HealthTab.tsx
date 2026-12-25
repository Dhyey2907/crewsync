// The Project health tab: Check everyone, package clashes, AI reviews, merging and bug snapshots,
// each with its switch.
import {useEffect, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {Selector} from '@astryxdesign/core/Selector';
import {List, ListItem} from '@astryxdesign/core/List';
import {Avatar} from '@astryxdesign/core/Avatar';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Divider} from '@astryxdesign/core/Divider';
import type {CheckRun, CheckScript, Member, RoomState} from '@crewsync/shared';
import type {PersonQuality} from '../../electron/quality';
import {clashText, type Quality} from './useQuality';
import {ReceivedSnapshots, SendSnapshotButton} from './Snapshots';
import {ClashSection, SameSetup, TrySection, type Tools} from '../ahead/Ahead';

type Tone = 'success' | 'error' | 'warning' | 'neutral';
const LABEL = {build: 'Build', test: 'Tests'} as const;
const WORD: Record<CheckScript['state'], string> = {waiting: 'waiting', running: 'running…', passed: 'passed', failed: 'failed', stopped: 'stopped', missing: 'none in this project'};
const time = (t: number) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const runText = (r: CheckRun) =>
  r.scripts.map(s => `${LABEL[s.name]} ${WORD[s.state]}${s.ms !== undefined ? ` (${Math.max(1, Math.round(s.ms / 1000))} s)` : ''}`).join(' · ') + (r.done ? ` · ${time(r.at)}` : '');

/** One person's line: green, red, running, or why there is nothing to show. */
function healthLine(m: Member, isMe: boolean, p: PersonQuality | undefined, askedAt: number, now: number): {tone: Tone; text: string} {
  const their = isMe ? 'your' : 'their';
  if (!isMe && !m.online) return {tone: 'neutral', text: p?.run?.done ? `Offline. Last check: ${runText(p.run)}` : 'Offline'};
  if (p?.run && !p.run.done) return {tone: 'warning', text: runText(p.run)};
  if (!p) return {tone: 'neutral', text: askedAt && now - askedAt > 8000 ? 'No answer. Their CrewSync may be an older version.' : 'Not heard from yet'};
  if (p.checks === 'off') return {tone: 'neutral', text: isMe ? "You haven't allowed checks on your laptop" : "Hasn't allowed checks on their laptop"};
  if (p.checks === 'changed') return {tone: 'warning', text: `The build or test command changed on ${their} laptop, so it waits for ${their} OK`};
  if (p.checks === 'none') return {tone: 'neutral', text: `No build or test script on ${their} laptop`};
  if (!p.run) return {tone: 'neutral', text: 'Allowed, not checked yet'};
  const bad = p.run.scripts.some(s => s.state === 'failed' || s.state === 'stopped');
  return {tone: bad ? 'error' : 'success', text: runText(p.run)};
}

function PersonHealth({m, isMe, p, askedAt}: {m: Member; isMe: boolean; p: PersonQuality | undefined; askedAt: number}) {
  const [isShown, setIsShown] = useState(true);
  const line = healthLine(m, isMe, p, askedAt, Date.now());
  const bad = (p?.run?.scripts ?? []).filter(s => s.output && (s.state === 'failed' || s.state === 'stopped'));
  return (
    <ListItem
      startContent={<Avatar name={m.name} size="sm" tooltip={false} />}
      label={<Text weight="semibold">{isMe ? `${m.name} (you)` : m.name}</Text>}
      description={
        <VStack gap={2}>
          <HStack gap={1.5} vAlign="center">
            <StatusDot variant={line.tone} label={line.text} />
            <Text type="supporting">{line.text}</Text>
          </HStack>
          {isShown && bad.map(s => <CodeBlock key={s.name} code={s.output!} title={`${LABEL[s.name]}: what went wrong`} maxHeight={280} hasLineNumbers={false} hasLanguageLabel={false} />)}
        </VStack>
      }
      endContent={
        isMe && p?.run && !p.run.done ? (
          <Button label="Stop" size="sm" variant="ghost" onClick={() => void window.crewsync.quality.stopCheck()} />
        ) : bad.length ? (
          <Button label={isShown ? 'Hide' : 'What went wrong'} size="sm" variant="ghost" onClick={() => setIsShown(x => !x)} />
        ) : undefined
      }
    />
  );
}

export default function HealthTab(props: {q: Quality; state: RoomState; myId: string; canSend: boolean; autoWorkLimit?: number; onChanged: () => void; tools: Omit<Tools, 'others' | 'canSend'>}) {
  const {q, state, myId, canSend, autoWorkLimit, onChanged} = props;
  const v = q.view;
  // "No answer" shows a few seconds after asking, so look again then.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!v?.askedAt) return;
    const t = setTimeout(() => tick(x => x + 1), 8500);
    return () => clearTimeout(t);
  }, [v?.askedAt]);
  if (!v) return null;
  const s = v.settings;
  const people = state.members.filter(m => !m.hasLeft).sort((a, b) => Number(b.id === myId) - Number(a.id === myId));
  const others = people.filter(m => m.id !== myId);
  const tools: Tools = {...props.tools, others, canSend};
  const name = (id: string) => people.find(m => m.id === id)?.name ?? 'a teammate';
  const commands = [v.commands.build && `build: ${v.commands.build}`, v.commands.test && `test: ${v.commands.test}`].filter(Boolean).join('\n');
  const busy = !!v.me.run && !v.me.run.done;
  const failed = v.me.run?.scripts.find(x => x.state === 'failed')?.output ?? '';

  return (
    <VStack gap={6} padding={4} maxWidth={920}>
      <VStack gap={3}>
        <HStack gap={3} vAlign="center">
          <Heading level={3} accessibilityLevel={2}>
            Does it work for everyone?
          </Heading>
          <StackItem size="fill" />
          <Button label="Check everyone" variant="primary" size="sm" isDisabled={!canSend || busy} onClick={() => void window.crewsync.quality.checkEveryone()} />
        </HStack>
        <Text color="secondary">Runs the project's own build and tests on each person's laptop, for everyone who allowed it.</Text>
        <List hasDividers>
          {people.map(m => (
            <PersonHealth key={m.id} m={m} isMe={m.id === myId} p={m.id === myId ? v.me : v.people[m.id]} askedAt={v.askedAt} />
          ))}
        </List>
        {v.me.checks === 'changed' && (
          <Banner
            status="warning"
            collapsible={false}
            title="The build or test command in package.json changed"
            description="Nothing runs until you have looked at the new commands below."
            endContent={<Button label="Allow these" size="sm" variant="primary" onClick={() => q.set({checks: true})} />}
          />
        )}
        <Switch
          label="Let my crew run this project's checks on my laptop"
          description="Anyone in the room can then start the scripts below on your copy of the project, including changes you brought in from others. They can't send a command. Results, with the failing part, go to the room. Each script stops after 5 minutes. Off by default."
          value={s.checks}
          onChange={on => q.set({checks: on})}
        />
        {commands ? (
          <CodeBlock code={commands} title="From your package.json" hasLineNumbers={false} hasLanguageLabel={false} isWrapped maxHeight={160} />
        ) : (
          <Text type="supporting" color="secondary">
            This project has no build or test script in package.json, so there is nothing to run yet.
          </Text>
        )}
      </VStack>

      <Divider />
      <TrySection t={tools} />

      <Divider />
      <ClashSection t={tools} />

      <Divider />
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          Packages and settings
        </Heading>
        <Switch
          label="Warn about package clashes"
          description="Shares the names and versions of packages you add, change or remove in package.json, so you hear early when two of you touch the same one. Works between people who have it on. Off by default."
          value={s.depGuard}
          onChange={on => q.set({depGuard: on})}
        />
        {s.depGuard && !q.clashes.length && <Text color="secondary">No clashes.</Text>}
        {q.clashes.length > 0 && (
          <List hasDividers>
            {q.clashes.map(c => (
              <ListItem
                key={`${c.who} ${c.name}`}
                startContent={<StatusDot variant={c.same ? 'neutral' : 'warning'} label={c.same ? 'Same version' : 'Different versions'} />}
                label={<Text type="code">{c.name}</Text>}
                description={<Text type="supporting">{clashText(c, name(c.who))}</Text>}
                endContent={<Button label="It's sorted" size="sm" variant="ghost" onClick={() => void window.crewsync.quality.settle(c.name)} />}
              />
            ))}
          </List>
        )}
        <SameSetup t={tools} />
      </VStack>

      <Divider />
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          Reviews by your AI
        </Heading>
        <Switch
          label="Have my AI review what teammates finish"
          description="When someone finishes a task, your AI reads the files that changed and posts comments in the chat. It can't edit or run anything. This uses your own AI plan: at most 5 an hour, within your daily limit. Needs file sharing on both sides. Off by default."
          value={s.reviews}
          onChange={on => q.set({reviews: on})}
        />
        {s.reviews && (
          <Selector
            label="Daily limit"
            description="The same limit as for auto-work. Once your AI has used this much today, nothing is reviewed until tomorrow."
            value={String(autoWorkLimit ?? 0)}
            onChange={x => void window.crewsync.setAutoWorkLimit(Number(x ?? 0)).then(onChanged)}
            options={[{value: '0', label: 'No limit'}, ...[1, 3, 5, 10].map(n => ({value: String(n), label: `$${n} a day`}))]}
          />
        )}
        {q.reviews.length > 0 && (
          <List hasDividers>
            {q.reviews.map(r => (
              <ListItem
                key={r.id}
                label={<Text weight="semibold">{`${r.who}: ${r.task}`}</Text>}
                description={<Text type="supporting">{r.text}</Text>}
                endContent={
                  <Text type="supporting" color="secondary">
                    {time(r.at)}
                  </Text>
                }
              />
            ))}
          </List>
        )}
      </VStack>

      <Divider />
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          Merging
        </Heading>
        <Switch
          label="Help me merge files two of us changed"
          description="Makes Merge both work on such files under File sharing. Keeps a copy of the last version you had in common, on your laptop only. You always see the result before it is saved."
          value={s.merge}
          onChange={on => q.set({merge: on})}
        />
        <Switch
          label="Let my AI merge lines we both changed"
          description="Only when you press the button. The file goes to your own AI and uses your own plan. Off by default."
          value={s.mergeAi}
          isDisabled={!s.merge}
          onChange={on => q.set({mergeAi: on})}
        />
      </VStack>

      <Divider />
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          Bug snapshots
        </Heading>
        <Switch
          label="Send and receive bug snapshots"
          description="A snapshot is sent only when you press Send, after you have seen exactly what is in it. Ones you get stay in a folder of their own."
          value={s.snapshots}
          onChange={on => q.set({snapshots: on})}
        />
        {s.snapshots && <SendSnapshotButton people={others} suggestedError={failed} isDisabled={!canSend} />}
        <ReceivedSnapshots list={v.snapshots} />
      </VStack>
    </VStack>
  );
}

/** On the Room tab: a version clash or a new bug snapshot, one line each. */
export function QualityNotices({q, state, onOpen}: {q: Quality; state: RoomState; onOpen: () => void}) {
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'A teammate';
  const clash = q.clashes.filter(c => !c.same);
  const unread = (q.view?.snapshots ?? []).filter(s => !s.seen);
  if (!clash.length && !unread.length) return null;
  return (
    <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
      {clash.length > 0 && (
        <Banner
          status="warning"
          collapsible={false}
          title={clash.length === 1 ? 'Two different versions of a package' : `${clash.length} packages with different versions`}
          description={`${clash[0].name}: ${clashText(clash[0], name(clash[0].who))}`}
          endContent={<Button label="Show" size="sm" onClick={onOpen} />}
        />
      )}
      {unread.length > 0 && (
        <Banner
          status="info"
          collapsible={false}
          title={unread.length === 1 ? `${unread[0].fromName} sent you a bug snapshot` : `${unread.length} new bug snapshots`}
          description={unread[0].error.split('\n')[0].slice(0, 140)}
          endContent={<Button label="Show" size="sm" onClick={onOpen} />}
        />
      )}
    </VStack>
  );
}
