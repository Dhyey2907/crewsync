// Shared notes in the side panel: read everyone's, add your own.
import {useState} from 'react';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {List, ListItem} from '@astryxdesign/core/List';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Divider} from '@astryxdesign/core/Divider';
import {MentionPicker, MentionText} from './Mentions';
import {useMarked} from './jump';
import {useLaptopSettings} from './Look';
import {deadEndText, isDeadEnd, type ClientMessage, type NoteKind, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';

const kinds: Array<{value: NoteKind; label: string; variant: 'info' | 'success' | 'warning'}> = [
  {value: 'decision', label: 'Decision', variant: 'info'},
  {value: 'discovery', label: 'Discovery', variant: 'success'},
  {value: 'dont-redo', label: "Don't redo", variant: 'warning'},
];
type Kind = NoteKind | 'dead-end';
const kindOf = (k: NoteKind) => kinds.find(x => x.value === k)!;

export default function NotesPanel(props: {
  state: RoomState | null;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
}) {
  const [laptop] = useLaptopSettings();
  const [kind, setKind] = useState<Kind>('decision');
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState('');
  const isDead = kind === 'dead-end';
  const all = props.state?.notes ?? [];
  const dead = laptop?.deadEnds ? all.filter(isDeadEnd) : [];
  const notes = laptop?.deadEnds ? all.filter(n => !isDeadEnd(n)) : all;
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? id;
  const secret = looksSecret(`${draft}\n${failed}`);
  const marked = useMarked('note');

  return (
    <VStack gap={3}>
      {notes.length ? (
        <List density="compact">
          {[...notes].reverse().map(n => (
            <ListItem
              key={n.id}
              id={`note-${n.id}`}
              isSelected={marked === n.id}
              label={<MentionText text={n.text} members={props.state!.members} />}
              description={`${kindOf(n.kind).label} · ${name(n.by)}`}
            />
          ))}
        </List>
      ) : (
        <EmptyState title="No shared notes yet" description="Write down what everyone should know, such as a decision or how something is named. Every AI in the room reads these before a task." />
      )}
      {dead.length > 0 && (
        <VStack gap={1}>
          <Text type="label" color="secondary">
            Dead ends
          </Text>
          <Text type="supporting" color="secondary">
            Tried and did not work. Every AI in the room is warned before it tries the same.
          </Text>
          <List density="compact">
            {[...dead].reverse().map(n => (
              <ListItem key={n.id} id={`note-${n.id}`} isSelected={marked === n.id} label={<Text>{n.text.replace(/^Dead end: /, '')}</Text>} description={name(n.by)} />
            ))}
          </List>
        </VStack>
      )}
      <Divider />
      <SegmentedControl label="Note type" value={kind} onChange={v => setKind(v as Kind)} size="sm" layout="fill">
        {kinds.map(k => (
          <SegmentedControlItem key={k.value} value={k.value} label={k.label} />
        ))}
        {laptop?.deadEnds ? <SegmentedControlItem value="dead-end" label="Dead end" /> : null}
      </SegmentedControl>
      <MentionPicker draft={draft} setDraft={setDraft} members={props.state?.members ?? []} />
      <TextArea
        label="New note"
        isLabelHidden
        value={draft}
        onChange={setDraft}
        rows={3}
        placeholder={isDead ? 'What was tried' : 'Something the whole crew should know'}
        status={secret ? {type: 'error', message: `This looks like ${secret}. Notes are shared, so leave it out.`} : undefined}
      />
      {isDead && <TextArea label="Why it failed" isLabelHidden value={failed} onChange={setFailed} rows={2} placeholder="Why it did not work" />}
      {props.lastError && <Text color="secondary">{props.lastError}</Text>}
      <HStack gap={2}>
        <Button
          label="Share note"
          variant="primary"
          size="sm"
          isDisabled={!props.canSend || draft.trim().length < 3 || (isDead && failed.trim().length < 3) || !!secret}
          onClick={() => {
            const note = isDead ? {kind: 'dont-redo' as const, text: deadEndText(draft, failed)} : {kind, text: draft.trim()};
            if (props.send({type: 'add_note', ...note})) (setDraft(''), setFailed(''));
          }}
        />
      </HStack>
    </VStack>
  );
}
