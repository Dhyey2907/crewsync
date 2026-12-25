// When the work is over: keep the room as one file, and then the host can close it for everyone.
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import type {ClientMessage, RoomState} from '@crewsync/shared';
import SettingsSection from './SettingsSection';
import {roomFileHtml} from './roomFile';
import {useLaptopSettings} from './Look';

export default function FinishRoom({state, myId, projectName, canSend, send}: {state: RoomState | null; myId: string | undefined; projectName: string; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [laptop] = useLaptopSettings();
  const [saved, setSaved] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  if (!laptop?.roomFile || !state || !myId) return null;
  const isHost = state.host === myId;
  const others = state.members.filter(m => m.id !== myId && !m.hasLeft).map(m => m.name);
  const save = async () => {
    setNote(null);
    const r = await window.crewsync.saveRoomFile(roomFileHtml(state, projectName, Date.now()));
    if (r.ok) setSaved(r.file ?? null);
    else if (r.error) setNote(r.error);
  };
  return (
    <SettingsSection id="finish" title="Save or close this room" about="One file with the chat, notes and decisions">
      <VStack gap={3}>
        <Text color="secondary">Makes one page with the chat, notes, decisions and the board. Private messages and pictures are not in it.</Text>
        <HStack gap={2} wrap="wrap">
          <Button label="Save the room as a file" size="sm" onClick={() => void save()} />
          {isHost && <Button label="Close the room" size="sm" variant="destructive" isDisabled={!canSend} onClick={() => setIsAsking(true)} />}
        </HStack>
        {saved && <Text type="supporting" color="secondary" style={{overflowWrap: 'anywhere'}}>{`Saved to ${saved}`}</Text>}
        {note && <Text type="supporting" color="secondary">{note}</Text>}
        {!isHost && <Text type="supporting" color="secondary">Only the host can close the room. You can leave it above whenever you like.</Text>}
      </VStack>
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking} width={460} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Close this room for everyone?</Heading>
          <Text>
            {others.length ? `${others.join(', ')} and you leave it at once.` : 'You leave it at once.'} The chat, notes and board are deleted from the relay, and nobody can come back in. This can not be undone.
          </Text>
          <Text color="secondary">{saved ? 'You saved a copy. Others who want one should save theirs first.' : 'You have not saved a copy yet. Others who want one should save theirs first.'} Everyone keeps the project files on their own laptop.</Text>
          <HStack gap={2} wrap="wrap">
            {!saved && <Button label="Save a copy first" variant="primary" onClick={() => void save()} />}
            <Button label="Close it for everyone" variant="destructive" isDisabled={!canSend} onClick={() => send({type: 'close_room'}) && setIsAsking(false)} />
            <Button label="Keep it open" variant="ghost" onClick={() => setIsAsking(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </SettingsSection>
  );
}
