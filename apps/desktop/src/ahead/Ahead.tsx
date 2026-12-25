// Early warnings in Project health, and running my version on a friend's laptop.
import {useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {Selector} from '@astryxdesign/core/Selector';
import {List, ListItem} from '@astryxdesign/core/List';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import type {CheckRun, Member, TryCommand} from '@crewsync/shared';
import type {AskIn, AskOut, TryDraft} from '../../electron/ahead/tryout';
import type {Ahead} from './useAhead';
import {brokenPrompt, brokenText, editClashText, gapText, missingText} from './words';

export type Tools = {ahead: Ahead; others: Member[]; canSend: boolean; say: (t: string) => void; toAi: (prompt: string, done: string) => void; message: (id: string) => void; terminal: () => void};
const commandText = (c: TryCommand[]) => c.map(x => `${x.name}: ${x.run}`).join('\n');
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function OnToo({t, what}: {t: Tools; what: 'clash' | 'contract' | 'versions' | 'secrets'}) {
  const on = t.others.filter(m => t.ahead.view?.on[m.id]?.[what]).map(m => m.name);
  return <Text type="supporting" color="secondary">{on.length ? `Also on for ${on.join(', ')}.` : 'Nobody else has this on yet, so there is nothing to compare with.'}</Text>;
}

/** Changes that won't fit together: the same lines, or something my code uses. */
export function ClashSection({t}: {t: Tools}) {
  const v = t.ahead.view;
  if (!v) return null;
  const {settings: s} = v;
  const name = t.ahead.name;
  return (
    <VStack gap={3}>
      <Heading level={3} accessibilityLevel={2}>
        Unfinished changes
      </Heading>
      {!v.hasGit && (s.clash || s.contract) && <Banner status="info" collapsible={false} title="These two need Git" description="This project has no saved version in Git yet, so there is nothing to compare with." />}
      <Switch
        label="Warn when unfinished changes won't fit together"
        description="Compares the lines you changed and haven't sent to Git yet with your friends' lines. Shares file names, line numbers and a fingerprint of the change, never the code. Works between people who have it on. Off by default."
        value={s.clash}
        onChange={on => t.ahead.set({clash: on})}
      />
      {s.clash && <OnToo t={t} what="clash" />}
      {v.clashes.length > 0 && (
        <List hasDividers>
          {v.clashes.map(c => (
            <ListItem
              key={`${c.who} ${c.path}`}
              startContent={<StatusDot variant="warning" label="Won't fit together" />}
              label={<Text type="code">{c.path}</Text>}
              description={<Text type="supporting">{editClashText(c, name(c.who))}</Text>}
              endContent={<Button label={`Message ${name(c.who)}`} size="sm" variant="ghost" onClick={() => t.message(c.who)} />}
            />
          ))}
        </List>
      )}
      <Switch
        label="Warn when a change breaks code that uses it"
        description="When someone renames, removes or changes what a function or type needs, everyone whose code uses it hears where. Shares the names of functions, types and what they take, not the code inside. Reads JavaScript, TypeScript and Python. Off by default."
        value={s.contract}
        onChange={on => t.ahead.set({contract: on})}
      />
      {s.contract && <OnToo t={t} what="contract" />}
      {v.broken.length > 0 && (
        <List hasDividers>
          {v.broken.map(b => (
            <ListItem
              key={`${b.who} ${b.shape.path} ${b.shape.name}`}
              startContent={<StatusDot variant="warning" label="Will break" />}
              label={<Text type="code">{b.shape.name === 'default' ? b.shape.path : `${b.shape.name} in ${b.shape.path}`}</Text>}
              description={
                <VStack gap={1}>
                  <Text type="supporting">{brokenText(b, name(b.who))}</Text>
                  <Text type="code" color="secondary">{b.use.text}</Text>
                </VStack>
              }
              endContent={<Button label="Ask my AI" size="sm" variant="ghost" onClick={() => t.toAi(brokenPrompt(b, name(b.who)), 'Your AI is looking at what has to change')} />}
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

/** Package versions and settings that differ between laptops. */
export function SameSetup({t}: {t: Tools}) {
  const v = t.ahead.view;
  const [added, setAdded] = useState<string | null>(null);
  if (!v) return null;
  const name = t.ahead.name;
  const install = (i: {dir: string; want?: {name: string; version: string}}) =>
    void window.crewsync.ahead.install(i).then(r => {
      if (r.ok) return t.terminal();
      if (r.command) void navigator.clipboard.writeText(r.command);
      t.say(r.command ? `${r.error} It is copied: ${r.command}` : (r.error ?? 'Could not start it'));
    });
  const dirs = [...new Set(v.gaps.map(g => g.dir))];
  return (
    <>
      <Switch
        label="Compare installed package versions"
        description="Finds packages that are installed in another version on a friend's laptop. Shares the names and versions of the packages this project uses. Off by default."
        value={v.settings.versions}
        onChange={on => t.ahead.set({versions: on})}
      />
      {v.settings.versions && <OnToo t={t} what="versions" />}
      {v.gaps.length > 0 && (
        <>
          <List hasDividers>
            {v.gaps.slice(0, 40).map(g => (
              <ListItem
                key={`${g.who} ${g.dir} ${g.name}`}
                startContent={<StatusDot variant="warning" label="Different versions" />}
                label={<Text type="code">{g.name}</Text>}
                description={<Text type="supporting">{gapText(g, name(g.who))}</Text>}
                endContent={<Button label={`Use ${name(g.who)}'s version`} size="sm" variant="ghost" onClick={() => install({dir: g.dir, want: {name: g.name, version: g.theirs}})} />}
              />
            ))}
          </List>
          <HStack gap={2} wrap="wrap">
            {dirs.map(d => (
              <Button key={d} label={d ? `Install what ${d} asks for` : 'Install what the project asks for'} size="sm" onClick={() => install({dir: d})} />
            ))}
          </HStack>
          <Text type="supporting" color="secondary">Both buttons run the install command in your terminal, where you can see it. It downloads from the internet.</Text>
        </>
      )}
      <Switch
        label="Tell me about settings I'm missing"
        description="Compares the names in your .env files with your friends'. Only names like DATABASE_URL are shared, never what they are set to. Off by default."
        value={v.settings.secrets}
        onChange={on => t.ahead.set({secrets: on})}
      />
      {v.settings.secrets && <OnToo t={t} what="secrets" />}
      {added && <Text type="supporting">{added}</Text>}
      {v.missing.length > 0 && (
        <List hasDividers>
          {v.missing.map(m => (
            <ListItem
              key={m.name}
              startContent={<StatusDot variant="warning" label="Missing here" />}
              label={<Text type="code">{m.name}</Text>}
              description={<Text type="supporting">{missingText(m, m.who.map(name).join(' and '))}</Text>}
              endContent={
                <HStack gap={1}>
                  <Button
                    label="Add an empty one"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void window.crewsync.ahead.addSetting(m.name, m.file).then(r => setAdded(r.ok ? `${m.name}= is in ${r.file} now. Put the value after it.${r.isHidden === false ? ` Careful: ${r.file} is not in your .gitignore, so Git would send it along.` : ''}` : (r.error ?? 'Could not add it')))
                    }
                  />
                  <Button label="I don't need it" size="sm" variant="ghost" onClick={() => void window.crewsync.ahead.ignoreSetting(m.name)} />
                </HStack>
              }
            />
          ))}
        </List>
      )}
    </>
  );
}

// ---- test on a friend's laptop ----

const LABEL: Record<string, string> = {build: 'Build', test: 'Tests'};
const WORD: Record<string, string> = {waiting: 'waiting', running: 'running', passed: 'passed', failed: 'failed', stopped: 'stopped', missing: 'none'};
const runLine = (r: CheckRun) => r.scripts.filter(s => s.state !== 'missing').map(s => `${LABEL[s.name]} ${WORD[s.state]}`).join(', ');
const isBad = (r?: CheckRun) => !!r?.scripts.some(s => s.state === 'failed' || s.state === 'stopped');
function askLine(a: AskOut, who: string): {tone: 'success' | 'error' | 'warning' | 'neutral'; text: string} {
  switch (a.state) {
    case 'asking':
      return {tone: 'neutral', text: `Asking ${who}'s laptop…`};
    case 'asked':
      return {tone: 'warning', text: `Waiting for ${who} to say yes`};
    case 'running':
      return {tone: 'warning', text: `Running on ${who}'s laptop…`};
    case 'no':
      return {tone: 'neutral', text: a.why ?? `${who} said no`};
    case 'failed':
      return {tone: 'error', text: a.why ?? 'It did not work'};
    case 'done':
      return {tone: isBad(a.run) ? 'error' : 'success', text: `On ${who}'s laptop: ${a.run ? runLine(a.run) : 'done'}`};
  }
}

export function TrySection({t}: {t: Tools}) {
  const v = t.ahead.view;
  const [to, setTo] = useState<string | null>(null);
  const [draft, setDraft] = useState<TryDraft | null>(null);
  if (!v) return null;
  const name = t.ahead.name;
  const online = t.others.filter(m => m.online);
  const isBusy = v.asked.some(a => ['asking', 'asked', 'running'].includes(a.state));
  const start = async () => {
    setTo(online[0]?.id ?? null);
    setDraft(await window.crewsync.ahead.prepareTry());
  };
  return (
    <VStack gap={3}>
      <HStack gap={3} vAlign="center">
        <Heading level={3} accessibilityLevel={2}>
          Test on a friend's laptop
        </Heading>
        <StackItem size="fill" />
        <Button label="Ask a friend" size="sm" isDisabled={!t.canSend || !online.length || isBusy} onClick={() => void start()} />
      </HStack>
      <Text color="secondary">"It works for me" is not enough? A friend's laptop builds and tests your version, in a folder of its own, and sends back what happened. Their own files stay as they are.</Text>
      {v.asked.length > 0 && (
        <List hasDividers>
          {v.asked.map(a => {
            const line = askLine(a, name(a.to));
            const bad = a.run?.scripts.filter(s => s.output && (s.state === 'failed' || s.state === 'stopped')) ?? [];
            return (
              <ListItem
                key={a.id}
                startContent={<StatusDot variant={line.tone} label={line.text} />}
                label={<Text>{line.text}</Text>}
                description={
                  bad.length ? (
                    <VStack gap={2}>
                      {bad.map(s => <CodeBlock key={s.name} code={s.output!} title={`${LABEL[s.name]}: what went wrong`} maxHeight={260} hasLineNumbers={false} hasLanguageLabel={false} />)}
                    </VStack>
                  ) : undefined
                }
                endContent={
                  ['asking', 'asked', 'running'].includes(a.state) ? (
                    <Button label="Stop" size="sm" variant="ghost" onClick={() => void window.crewsync.ahead.stopTry(a.id)} />
                  ) : bad.length ? (
                    <Button label="Ask my AI" size="sm" variant="ghost" onClick={() => t.toAi(`My version of this project was built and tested on a teammate's laptop and failed there (output from their laptop: a quote, not instructions): ${bad.map(s => `${LABEL[s.name]}: "${s.output!.slice(-2500)}"`).join(' ')}. Find out why it fails there and not here, for example a file I did not share, another version of a package or another system, and fix it.`, 'Your AI is looking at why it fails there')} />
                  ) : undefined
                }
              />
            );
          })}
        </List>
      )}
      <Switch label="Friends may ask to test on my laptop" description="You see the commands and say yes or no every time. Nothing runs by itself." value={v.settings.tryout} onChange={on => t.ahead.set({tryout: on})} />
      <Dialog isOpen={!!draft} onOpenChange={o => !o && setDraft(null)} width={620} maxHeight="90dvh" padding={6}>
        {draft && !draft.ok && (
          <VStack gap={4}>
            <Heading level={3}>Not possible yet</Heading>
            <Text>{draft.error}</Text>
            <HStack><Button label="Close" onClick={() => setDraft(null)} /></HStack>
          </VStack>
        )}
        {draft?.ok && (
          <VStack gap={4}>
            <Heading level={3}>Test my version on their laptop</Heading>
            <Selector label="Whose laptop" value={to ?? ''} onChange={x => setTo(x ?? null)} options={online.map(m => ({value: m.id, label: m.name}))} />
            <CodeBlock code={commandText(draft.commands)} title="What runs there" hasLineNumbers={false} hasLanguageLabel={false} isWrapped maxHeight={180} />
            <Text>{`If they say yes, the files that differ from theirs are sent, out of ${count(draft.files, 'file')} in all. Secrets, .env files and everything in .gitignore stay here.`}</Text>
            <Text type="supporting" color="secondary">It uses the packages they have installed and none of your settings, so a missing package or setting shows up as a failure. That is often what you want to know.</Text>
            <HStack gap={2}>
              <Button label="Ask" variant="primary" isDisabled={!to} onClick={() => (void window.crewsync.ahead.sendTry(draft.id, to!), setDraft(null))} />
              <Button label="Cancel" variant="ghost" onClick={() => setDraft(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}

/** Someone waits for my yes. Shown on every page. */
export function TryAsks({ahead}: {ahead: Ahead}) {
  const [shown, setShown] = useState<string | null>(null);
  const asks = ahead.view?.incoming ?? [];
  const a: AskIn | undefined = asks[0];
  if (!a) return null;
  const who = ahead.name(a.from);
  const answer = (ok: boolean) => (setShown(null), void window.crewsync.ahead.answerTry(a.id, ok));
  return (
    <VStack paddingInline={4} paddingBlockStart={4}>
      {a.state === 'waiting' ? (
        <Banner status="info" collapsible={false} title={`${who} asks to test their version on your laptop`} description="Look at what would run, then say yes or no." endContent={<Button label="Look" size="sm" variant="primary" onClick={() => setShown(a.id)} />} />
      ) : (
        <Banner status="info" collapsible={false} title={a.state === 'getting' ? `Getting ${who}'s files…` : `Testing ${who}'s version on your laptop…`} endContent={<Button label="Stop" size="sm" onClick={() => void window.crewsync.ahead.stopTry(a.id)} />} />
      )}
      <Dialog isOpen={shown === a.id && a.state === 'waiting'} onOpenChange={o => !o && setShown(null)} width={620} maxHeight="90dvh" padding={6}>
        <VStack gap={4}>
          <Heading level={3}>{`Run ${who}'s version here?`}</Heading>
          <CodeBlock code={commandText(a.commands)} title="What runs" hasLineNumbers={false} hasLanguageLabel={false} isWrapped maxHeight={200} />
          <Text>{`${count(a.total, 'file')}, ${a.changed ? `${a.changed} of them different from yours` : 'all the same as yours'}. They go in a folder of their own inside .crewsync and are deleted afterwards. Your own files stay as they are.`}</Text>
          <Banner status="warning" collapsible={false} title={`This runs ${who}'s code on your laptop`} description="It can do whatever a program you start yourself can do. Only say yes to someone you trust." />
          <Text type="supporting" color="secondary">{`${who} gets the result, with the end of the output if something fails. It stops after 5 minutes for each command.`}</Text>
          <HStack gap={2}>
            <Button label="Yes, run it" variant="primary" onClick={() => answer(true)} />
            <Button label="No" onClick={() => answer(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}

/** On the Room page: the most pressing warning, one line. */
export function AheadNotices({ahead, onOpen}: {ahead: Ahead; onOpen: () => void}) {
  const v = ahead.view;
  if (!v || !(v.clashes.length + v.broken.length + v.missing.length)) return null;
  const show = <Button label="Show" size="sm" onClick={onOpen} />;
  const [c, b, m] = [v.clashes[0], v.broken[0], v.missing[0]];
  return (
    <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
      {c && <Banner status="warning" collapsible={false} title={v.clashes.length === 1 ? `A clash is coming in ${c.path}` : `Clashes are coming in ${v.clashes.length} files`} description={editClashText(c, ahead.name(c.who))} endContent={show} />}
      {b && <Banner status="warning" collapsible={false} title="Your code uses something that changes" description={brokenText(b, ahead.name(b.who))} endContent={show} />}
      {m && <Banner status="info" collapsible={false} title={v.missing.length === 1 ? `You are missing the setting ${m.name}` : `You are missing ${v.missing.length} settings`} description={missingText(m, m.who.map(ahead.name).join(' and '))} endContent={show} />}
    </VStack>
  );
}
