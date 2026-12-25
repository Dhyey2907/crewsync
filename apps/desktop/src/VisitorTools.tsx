// Two tests of the running app in the browser tab: an AI that uses it like someone new, and many visitors at once.
import {useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {looksSecret, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {CrowdReport} from '../electron/many-visitors';
import type {VisitReport, VisitStep} from '../electron/pretend-visitor';
import {addSpend} from './quality/spend';
import {boardItem, crowdPrompt, crowdWords, ms, visitPromptFor} from './visitor-words';

type Common = {url: string; onClose: () => void; state: RoomState | null; canSend: boolean; send: (m: ClientMessage) => boolean; give: (prompt: string, done: string) => Promise<boolean>};

function Actions({c, prompt, done, title, detail}: {c: Common; prompt: string; done: string; title: string; detail: string}) {
  const [note, setNote] = useState('');
  const put = () => {
    if (looksSecret(detail)) return 'Not put on the board: it looks like there is a key in it.';
    if (c.state?.board?.some(t => t.title === title && t.status !== 'done')) return 'It is on the board already.';
    return c.send({type: 'board_add', kind: 'bug', title, detail}) ? 'It is on the board.' : 'The board could not be reached.';
  };
  return (
    <>
      <Button label="Fix with my AI" size="sm" variant="primary" onClick={() => void c.give(prompt, done).then(ok => ok && c.onClose())} />
      <Button label="Put on the board" size="sm" isDisabled={!c.state || !c.canSend || !!note} onClick={() => setNote(put())} />
      {note && <Text type="supporting" color="secondary">{note}</Text>}
    </>
  );
}

export function PretendVisitor(c: Common) {
  const [goal, setGoal] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [steps, setSteps] = useState<VisitStep[]>([]);
  const [report, setReport] = useState<VisitReport | null>(null);
  useEffect(() => window.crewsync.appTools.onPretendStep(s => setSteps(all => [...all, s])), []);
  useEffect(() => () => void window.crewsync.appTools.stopPretending(), []);
  const start = async () => {
    setIsBusy(true);
    setSteps([]);
    setReport(null);
    const r = await window.crewsync.appTools.pretendVisitor(c.url, goal);
    addSpend(r.costUSD);
    setIsBusy(false);
    setReport(r);
    if (r.ok) setSteps(r.steps);
  };
  const trouble = steps.filter(s => s.stuck);
  const found = report?.ok ? report : null;
  return (
    <Dialog isOpen onOpenChange={o => !o && c.onClose()} width={680} maxHeight="90dvh" padding={6}>
      <VStack gap={4}>
        <Heading level={3}>Pretend visitor</Heading>
        {!found && <Text color="secondary">Your AI uses your app like someone who has never seen it, and says where it got stuck. At most 12 steps, each one a small question on your own AI plan. It fills in made-up details, so test entries can appear in your app.</Text>}
        {!found && <TextInput label="What does the visitor want?" placeholder="Sign up and make a first list" value={goal} onChange={setGoal} isDisabled={isBusy} />}
        {report && !report.ok && report.error !== 'Stopped' && <Text>{report.error}</Text>}
        {found && <Text weight="semibold">{found.reached ? 'The visitor got there' : 'The visitor did not get there'}</Text>}
        {found && <Text>{found.summary}</Text>}
        {steps.length > 0 && (
          <VStack gap={3} style={{maxHeight: '42vh', overflowY: 'auto'}}>
            {steps.map(s => (
              <VStack key={s.n} gap={0.5}>
                <Text style={{overflowWrap: 'anywhere'}}>{`${s.n}. ${s.did}`}</Text>
                {s.thought && <Text type="supporting" color="secondary">{s.thought}</Text>}
                {s.stuck && <Text type="supporting" weight="semibold">{`Got stuck: ${s.stuck}`}</Text>}
              </VStack>
            ))}
          </VStack>
        )}
        {isBusy && <Text color="secondary">{steps.length ? 'Thinking about the next step…' : 'Looking at the first page…'}</Text>}
        {!!found?.errors.length && <Text type="supporting" color="secondary" style={{overflowWrap: 'anywhere'}}>{`The app reported errors meanwhile: ${found.errors.slice(0, 3).join('; ')}`}</Text>}
        <HStack gap={2} vAlign="center">
          {!found && !isBusy && <Button label="Start" variant="primary" size="sm" onClick={() => void start()} />}
          {isBusy && <Button label="Stop" size="sm" onClick={() => void window.crewsync.appTools.stopPretending()} />}
          {found && (trouble.length > 0 || !found.reached || found.errors.length > 0) && <Actions c={c} prompt={visitPromptFor(goal, found)} done="Your AI is making it clearer" {...boardItem(goal, found)} />}
          {found && <Button label="Again" size="sm" variant="ghost" onClick={() => (setReport(null), setSteps([]))} />}
          <StackItem size="fill" />
          <Button label="Close" size="sm" variant="ghost" onClick={c.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export function ManyVisitors(c: Common) {
  const [count, setCount] = useState('50');
  const [isBusy, setIsBusy] = useState(false);
  const [report, setReport] = useState<CrowdReport | null>(null);
  useEffect(() => () => void window.crewsync.appTools.stopVisitors(), []);
  const start = async () => {
    setIsBusy(true);
    setReport(null);
    setReport(await window.crewsync.appTools.manyVisitors(c.url, Number(count)));
    setIsBusy(false);
  };
  const r = report?.ok ? report : null;
  const words = r && crowdWords(r);
  return (
    <Dialog isOpen onOpenChange={o => !o && c.onClose()} width={680} maxHeight="90dvh" padding={6}>
      <VStack gap={4}>
        <Heading level={3}>Many visitors</Heading>
        <Text color="secondary">Opens your app like many people at once for about 10 seconds. Only an app on this laptop, and it only opens pages: no buttons, no forms.</Text>
        <Selector label="Visitors at once" value={count} onChange={v => v && setCount(v)} isDisabled={isBusy} options={['10', '50', '100'].map(v => ({value: v, label: v}))} />
        {isBusy && <Text color="secondary">Visitors are coming in…</Text>}
        {report && !report.ok && <Text>{report.error}</Text>}
        {r && words && (
          <VStack gap={3}>
            <Text weight="semibold">{words.title}</Text>
            <Text>{words.text}</Text>
            <VStack gap={2} style={{maxHeight: '30vh', overflowY: 'auto'}}>
              {r.pages.map(p => (
                <VStack key={p.path} gap={0}>
                  <Text style={{overflowWrap: 'anywhere'}}>{p.path}</Text>
                  <Text type="supporting" color="secondary">{`Opened ${p.opened} times, usually in ${ms(p.typical)}, the slowest in ${ms(p.slow)}${p.failed ? `. ${p.failed} failed: ${p.why}` : ''}`}</Text>
                </VStack>
              ))}
            </VStack>
            <Text type="supporting" color="secondary">A dev server is slower than the finished app online, and here your laptop plays both sides. Pages your app only draws in the browser are not found by this test.</Text>
          </VStack>
        )}
        <HStack gap={2} vAlign="center">
          {isBusy ? <Button label="Stop" size="sm" onClick={() => void window.crewsync.appTools.stopVisitors()} /> : <Button label={r ? 'Again' : 'Start'} size="sm" variant={r ? 'secondary' : 'primary'} onClick={() => void start()} />}
          {r && r.verdict !== 'fine' && <Actions c={c} prompt={crowdPrompt(r)} done="Your AI is looking at what slows it down" title={words!.title.slice(0, 110)} detail={r.pages.filter(p => p.failed || p.slow > 1000).map(p => `${p.path}: ${p.failed} of ${p.opened} failed, slowest ${ms(p.slow)}`).join('\n').slice(0, 1500) || words!.text} />}
          <StackItem size="fill" />
          <Button label="Close" size="sm" variant="ghost" onClick={c.onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
