// Quick votes in the chat, and the pinned messages above it.
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {ToggleButton} from '@astryxdesign/core/ToggleButton';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {mayEndPoll, POLL_OPTIONS_MAX, pollResult, type ClientMessage, type Poll, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {goTo} from './jump';
import {CrewAvatar} from './Profile';

type Send = (m: ClientMessage) => boolean;
type Shared = {state: RoomState; myId: string | undefined; name: (id: string) => string; canSend: boolean; send: Send};

export function PollRow({poll: p, state, myId, name, canSend, send, isMarked}: Shared & {poll: Poll; isMarked: boolean}) {
  const {counts, total, winner} = pollResult(p);
  const open = !p.closedAt;
  const mine = myId ? p.votes[myId] : undefined;
  const mayEnd = !!myId && mayEndPoll(state, p, myId);
  return (
    <ListItem
      id={`poll-${p.id}`}
      align="start"
      isSelected={isMarked}
      startContent={<CrewAvatar id={p.by} name={name(p.by)} size="xsm" tooltip={false} />}
      label={
        <HStack gap={1.5} vAlign="center">
          <Text weight="semibold">{name(p.by)}</Text>
          <Text type="supporting" color="secondary">
            {open ? 'started a vote' : 'vote ended'}
          </Text>
        </HStack>
      }
      description={
        <VStack gap={2}>
          <Text weight="semibold">{p.question}</Text>
          {p.options.map((o, i) => {
            const who = Object.entries(p.votes).filter(([, v]) => v === i).map(([id]) => name(id));
            return (
              <VStack key={i} gap={0.5}>
                <ProgressBar
                  label={i === winner && !open ? `${o} (chosen)` : o}
                  value={counts[i]}
                  max={Math.max(total, 1)}
                  hasValueLabel
                  formatValueLabel={v => (v === 1 ? '1 vote' : `${v} votes`)}
                  variant={i === winner && !open ? 'success' : 'accent'}
                />
                <HStack gap={2} vAlign="center">
                  <Text type="supporting" color="secondary">
                    {who.join(', ')}
                  </Text>
                  <StackItem size="fill" />
                  {open && (
                    <ToggleButton
                      size="sm"
                      label={mine === i ? `Your vote: ${o}` : `Vote for ${o}`}
                      isPressed={mine === i}
                      isDisabled={!canSend}
                      onPressedChange={() => send({type: 'poll_vote', id: p.id, option: mine === i ? null : i})}
                    >
                      {mine === i ? 'Your vote' : 'Vote'}
                    </ToggleButton>
                  )}
                </HStack>
              </VStack>
            );
          })}
          <HStack gap={2} wrap="wrap" vAlign="center">
            {open && mayEnd && <Button label="End the vote" size="sm" isDisabled={!canSend} onClick={() => send({type: 'poll_close', id: p.id})} />}
            {!open && winner !== null && !p.noted && (
              <Button label="Make it a decision" size="sm" variant="primary" isDisabled={!canSend} onClick={() => send({type: 'poll_to_note', id: p.id})} />
            )}
            {!open && winner === null && <Text type="supporting" color="secondary">{total ? "It's a tie, so nothing is decided." : 'Nobody voted.'}</Text>}
            {p.noted && <Text type="supporting" color="secondary">Saved as a decision in Notes.</Text>}
            {!open && mayEnd && <Button label="Remove" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'poll_remove', id: p.id})} />}
          </HStack>
        </VStack>
      }
    />
  );
}

export function StartVoteButton({canSend, send}: {canSend: boolean; send: Send}) {
  const [isOpen, setIsOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const filled = options.map(o => o.trim()).filter(Boolean);
  const secret = looksSecret([question, ...options].join('\n'));
  const twice = new Set(filled.map(o => o.toLowerCase())).size !== filled.length;
  const start = () => {
    if (!send({type: 'poll_add', question: question.trim(), options: filled})) return;
    setIsOpen(false);
    setQuestion('');
    setOptions(['', '']);
  };
  return (
    <>
      <Button label="Start a vote" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => setIsOpen(true)} />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={480} padding={6} purpose="form">
        <VStack gap={3}>
          <Heading level={3}>Start a vote</Heading>
          <Text color="secondary">Everyone in the room can vote, and sees who voted for what.</Text>
          <TextInput label="Question" value={question} onChange={v => setQuestion(v.slice(0, 200))} />
          {options.map((o, i) => (
            <TextInput key={i} label={`Choice ${i + 1}`} value={o} onChange={v => setOptions(all => all.map((x, j) => (j === i ? v.slice(0, 80) : x)))} />
          ))}
          {options.length < POLL_OPTIONS_MAX && (
            <HStack>
              <Button label="Add a choice" size="sm" onClick={() => setOptions(all => [...all, ''])} />
            </HStack>
          )}
          {secret && <Text color="secondary">{`This looks like it contains ${secret}. Votes are shared, so leave it out.`}</Text>}
          {twice && <Text color="secondary">Two choices are the same.</Text>}
          <HStack gap={2}>
            <Button label="Start the vote" variant="primary" isDisabled={!question.trim() || filled.length < 2 || !!secret || twice} onClick={start} />
            <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

/** Above the chat: what is pinned and which votes are still open. Choosing one scrolls to it. */
export function PinnedStrip({state, name, canSend, send}: Shared) {
  const [isOpen, setIsOpen] = useState(false);
  const pinned = (state.pins ?? []).flatMap(p => state.chat?.find(c => c.id === p.id && !c.to) ?? []);
  const open = (state.polls ?? []).filter(p => !p.closedAt);
  if (!pinned.length && !open.length) return null;
  const parts = [pinned.length ? `${pinned.length} pinned` : null, open.length ? `${open.length} open ${open.length === 1 ? 'vote' : 'votes'}` : null];
  return (
    <VStack gap={1}>
      <HStack>
        <Button label={parts.filter(Boolean).join(', ')} size="sm" aria-expanded={isOpen} onClick={() => setIsOpen(o => !o)} />
      </HStack>
      {isOpen && (
        <List density="compact" hasDividers>
          {pinned.map(c => (
            <ListItem
              key={c.id}
              label={c.text}
              description={`Pinned, from ${name(c.by)}`}
              onClick={() => goTo({kind: 'chat', id: c.id})}
              endContent={<Button label="Unpin" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'pin', id: c.id, on: false})} />}
            />
          ))}
          {open.map(p => (
            <ListItem key={p.id} label={p.question} description={`Open vote, from ${name(p.by)}`} onClick={() => goTo({kind: 'poll', id: p.id})} />
          ))}
        </List>
      )}
    </VStack>
  );
}
