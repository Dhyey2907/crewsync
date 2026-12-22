// Shared notes in the side panel: read everyone's, add your own.
import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {List, ListItem} from '@astryxdesign/core/List';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Divider} from '@astryxdesign/core/Divider';
import {MentionPicker, MentionText} from './Mentions';
import {useMarked} from './jump';
import {looksSecret, type ClientMessage, type NoteKind, type RoomState} from '@crewsync/shared';

const kinds: Array<{value: NoteKind; label: string; variant: 'info' | 'success' | 'warning'}> = [
  {value: 'decision', label: 'Decision', variant: 'info'},
  {value: 'discovery', label: 'Discovery', variant: 'success'},
  {value: 'dont-redo', label: "Don't redo", variant: 'warning'},
];
const kindOf = (k: NoteKind) => kinds.find(x => x.value === k)!;

export default function NotesPanel(props: {
  state: RoomState | null;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
}) {
  const [kind, setKind] = useState<NoteKind>('decision');
  const [draft, setDraft] = useState('');
  const notes = props.state?.notes ?? [];
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? id;
  const secret = looksSecret(draft);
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
        <Text color="secondary">No shared notes yet. Every AI in the room reads these before a task.</Text>
      )}
      <Divider />
      <SegmentedControl label="Note type" value={kind} onChange={v => setKind(v as NoteKind)} size="sm" layout="fill">
        {kinds.map(k => (
          <SegmentedControlItem key={k.value} value={k.value} label={k.label} />
        ))}
      </SegmentedControl>
      <MentionPicker draft={draft} setDraft={setDraft} members={props.state?.members ?? []} />
      <TextArea
        label="New note"
        isLabelHidden
        value={draft}
        onChange={setDraft}
        rows={3}
        placeholder="Something the whole crew should know"
        status={secret ? {type: 'error', message: `This looks like ${secret}. Notes are shared, so leave it out.`} : undefined}
      />
      {props.lastError && <Text color="secondary">{props.lastError}</Text>}
      <HStack gap={2}>
        <Button
          label="Share note"
          variant="primary"
          size="sm"
          isDisabled={!props.canSend || draft.trim().length < 3 || !!secret}
          onClick={() => {
            if (props.send({type: 'add_note', kind, text: draft.trim()})) setDraft('');
          }}
        />
      </HStack>
    </VStack>
  );
}
