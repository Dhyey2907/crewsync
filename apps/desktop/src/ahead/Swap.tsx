// Swap seats: trade tasks with a friend. Both write where they are and pick which unfinished files go along; nothing
// changes hands until both said yes.
import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Banner} from '@astryxdesign/core/Banner';
import {SWAP_NOTE, type ClientMessage, type Member, type RoomState, type Swap} from '@crewsync/shared';
import {looksSecret} from '../secretCheck';
import {isMine, type Ahead} from './useAhead';
import {andMore, filesText, swapPrompt} from './words';

type Send = (m: ClientMessage) => boolean;

/** Asking (no `swap`), or answering one. */
export function SwapDialog({me, other, swap, send, onClose}: {me: Member; other: Member; swap?: Swap; send: Send; onClose: () => void}) {
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<{hasGit: boolean; files: string[]; left: string[]} | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void window.crewsync.ahead.swapFiles().then(setFiles), []);
  const [mine, theirs] = swap ? [swap.forTask, swap.task] : [me.task, other.task];
  const secret = looksSecret(note);
  const go = async () => {
    await window.crewsync.ahead.swapPlan(other.id, (files?.files ?? []).filter(f => !off.includes(f)));
    const ok = swap ? send({type: 'swap_answer', id: swap.id, ok: true, ...(note.trim() ? {note: note.trim()} : {})}) : send({type: 'swap_ask', to: other.id, note: note.trim()});
    ok ? onClose() : setError('The room could not be reached. Try again.');
  };
  return (
    <Dialog isOpen onOpenChange={o => !o && onClose()} width={600} maxHeight="90dvh" padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>{`Swap tasks with ${other.name}`}</Heading>
        <VStack gap={1}>
          <Text>{`You give: ${mine}`}</Text>
          <Text>{`You get: ${theirs}`}</Text>
        </VStack>
        {swap && (
          <VStack gap={1}>
            <Text type="supporting" color="secondary">{`${other.name} writes`}</Text>
            <Text>{swap.note}</Text>
          </VStack>
        )}
        <TextArea label="Where you are with it" description={`What is done, what is next, what to watch out for. ${other.name} and their AI read this.`} rows={3} value={note} onChange={v => setNote(v.slice(0, SWAP_NOTE))} />
        {secret && <Text color="secondary">{`This looks like it contains ${secret}. Leave it out.`}</Text>}
        {files && !files.hasGit && <Text type="supporting" color="secondary">This project has no saved version in Git, so CrewSync can't tell which files are unfinished. Only the notes go along.</Text>}
        {files?.hasGit && !files.files.length && <Text type="supporting" color="secondary">You have no unfinished files, so only the notes go along.</Text>}
        {!!files?.files.length && (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">{`Unfinished files ${other.name} gets a copy of. Yours stay too.`}</Text>
            <VStack gap={1} style={{maxHeight: '24vh', overflowY: 'auto'}}>
              {files.files.map(f => <CheckboxInput key={f} label={f} value={!off.includes(f)} onChange={v => setOff(o => (v ? o.filter(x => x !== f) : [...o, f]))} />)}
            </VStack>
          </VStack>
        )}
        {!!files?.left.length && <Text type="supporting" color="secondary">{`Too big to go along: ${andMore(files.left)}.`}</Text>}
        {error && <Text color="secondary">{error}</Text>}
        <HStack gap={2}>
          <Button label={swap ? 'Yes, swap' : 'Ask to swap'} variant="primary" isDisabled={!files || !!secret || (!swap && !note.trim())} onClick={() => void go()} />
          <Button label="Cancel" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

const SEEN = 'crewsync.swaps.seen';
const seenNow = () => JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[];

export function SwapNotices({state, myId, canSend, send, ahead, toAi}: {state: RoomState; myId: string; canSend: boolean; send: Send; ahead: Ahead; toAi: (prompt: string, done: string) => void}) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(seenNow);
  const me = state.members.find(m => m.id === myId);
  const all = (state.extras?.swaps ?? []).filter(s => isMine(s, myId));
  const s = all.find(x => x.state === 'waiting') ?? all.findLast(x => !seen.includes(x.id) && Date.now() - (x.answeredAt ?? 0) < 86_400_000);
  const other = s && state.members.find(m => m.id === (s.from === myId ? s.to : s.from));
  useEffect(() => setIsOpen(false), [s?.id, s?.state]);
  if (!me || !s || !other) return null;
  const close = () => {
    const next = [...seen, s.id].slice(-60);
    localStorage.setItem(SEEN, JSON.stringify(next));
    setSeen(next);
  };
  const files = ahead.swapped?.from === other.id && s.answeredAt && ahead.swapped.at > s.answeredAt - 600_000 ? ahead.swapped : null;
  const got = s.from === myId ? s.forTask : s.task;
  const note = s.from === myId ? s.answer : s.note;
  return (
    <VStack paddingInline={4} paddingBlockStart={4}>
      {s.state === 'waiting' && s.to === myId && (
        <Banner
          status="info"
          collapsible={false}
          title={`${other.name} wants to swap tasks with you`}
          description={`You would get "${s.task}" and give "${s.forTask}". ${other.name}: ${s.note}`}
          endContent={
            <HStack gap={2}>
              <Button label="Look and swap" size="sm" variant="primary" isDisabled={!canSend} onClick={() => setIsOpen(true)} />
              <Button label="No, keep mine" size="sm" isDisabled={!canSend} onClick={() => send({type: 'swap_answer', id: s.id, ok: false})} />
            </HStack>
          }
        />
      )}
      {s.state === 'waiting' && s.from === myId && <Banner status="info" collapsible={false} title={`Waiting for ${other.name} to say yes to the swap`} endContent={<Button label="Take it back" size="sm" isDisabled={!canSend} onClick={() => send({type: 'swap_answer', id: s.id, ok: false})} />} />}
      {s.state === 'yes' && (
        <Banner
          status="success"
          collapsible={false}
          title={`You are on "${got}" now`}
          description={[note ? `${other.name}: ${note}` : '', files ? filesText(files) : '', ahead.isTooBig ? 'Your unfinished files were too big to send (over 8 MB), so share them another way.' : ''].filter(Boolean).join(' ')}
          endContent={
            <HStack gap={2}>
              <Button label="Tell my AI" size="sm" variant="primary" onClick={() => (toAi(swapPrompt(s, myId, other.name, files), 'Your AI carries on with the new task'), close())} />
              <Button label="Close" size="sm" onClick={close} />
            </HStack>
          }
        />
      )}
      {s.state === 'no' && s.from === myId && <Banner status="info" collapsible={false} title={`No swap with ${other.name}`} description={s.answer ?? 'You both keep your own task.'} endContent={<Button label="Close" size="sm" onClick={close} />} />}
      {isOpen && <SwapDialog me={me} other={other} swap={s} send={send} onClose={() => setIsOpen(false)} />}
    </VStack>
  );
}
