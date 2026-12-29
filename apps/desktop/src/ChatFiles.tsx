// Files in chat: the button that sends one, and the card people see. A file never opens by itself.
import {useEffect, useState, type ReactNode} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {chatFileText, fileSize, readChatFileText, runsWhenOpened, type ChatFileRef, type ChatMessage, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {useLaptopSettings} from './Look';

type Offered = {ok: true; file: ChatFileRef} | {ok: false; error: string};
type Room = {state: RoomState | null; canSend: boolean; send: (m: ClientMessage) => boolean; to: string; thread?: string};

/** What the crew is about to get, with a line to go with it. Nothing is sent before "Send". */
export function SendFilesDialog({offered, room, onClose}: {offered: Offered[]; room: Room; onClose: () => void}) {
  const [caption, setCaption] = useState('');
  const good = offered.flatMap(o => (o.ok ? [o.file] : []));
  const bad = offered.flatMap(o => (o.ok ? [] : [o.error]));
  const to = room.to && room.to !== 'room' ? room.state?.members.find(m => m.id === room.to)?.name : null;
  const secret = looksSecret(caption);
  const send = () => {
    if (secret || !room.canSend) return;
    good.forEach((f, i) => room.send({type: 'chat', text: chatFileText(f, i ? '' : caption.slice(0, 1000)), ...(to ? {to: room.to} : {}), ...(room.thread ? {thread: room.thread} : {})} as ClientMessage));
    onClose();
  };
  return (
    <Dialog isOpen={offered.length > 0} onOpenChange={o => !o && onClose()} width={480} padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>{good.length ? `Send ${good.length === 1 ? 'this file' : `these ${good.length} files`} to ${to ?? 'the room'}?` : 'This can not be sent'}</Heading>
        {good.map(f => (
          <VStack key={f.id} gap={0}>
            <Text weight="semibold" style={{overflowWrap: 'anywhere'}}>{f.name}</Text>
            <Text type="supporting" color="secondary">{fileSize(f.size)}</Text>
          </VStack>
        ))}
        {bad.map(e => (
          <Text key={e} color="secondary">{e}</Text>
        ))}
        {good.length > 0 && (
          <>
            <TextInput label="Say something about it (optional)" value={caption} onChange={setCaption} onEnter={send} description={secret ? `That looks like ${secret}. Leave it out.` : undefined} />
            <Text type="supporting" color="secondary">It goes straight to the laptops of people who press Get it, while CrewSync is open here. The relay does not keep it.</Text>
          </>
        )}
        <HStack gap={2}>
          {good.length > 0 && <Button label="Send" variant="primary" isDisabled={!room.canSend || !!secret} onClick={send} />}
          <Button label={good.length ? 'Cancel' : 'Close'} variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export function FileButton(room: Room) {
  const [laptop] = useLaptopSettings();
  const [offered, setOffered] = useState<Offered[]>([]);
  const [isReading, setIsReading] = useState(false);
  if (!laptop?.sendFiles) return null;
  return (
    <>
      <Button
        label="Send a file"
        size="sm"
        variant="ghost"
        isLoading={isReading}
        isDisabled={!room.canSend}
        onClick={() => {
          setIsReading(true);
          void window.crewsync.chatFiles.choose().then(setOffered).finally(() => setIsReading(false));
        }}
      />
      {offered.length > 0 && <SendFilesDialog offered={offered} room={room} onClose={() => setOffered([])} />}
    </>
  );
}

function FileCard({file, message, state, myId}: {file: ChatFileRef & {caption: string}; message: ChatMessage; state: RoomState | null; myId: string | undefined}) {
  const [isHere, setIsHere] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => void window.crewsync.chatFiles.has(file.id).then(setIsHere), [file.id]);
  useEffect(() => window.crewsync.chatFiles.onProgress((id, p) => id === file.id && setPart(was => (was === null ? was : p))), [file.id]);
  const isMine = message.by === myId;
  const get = async () => {
    setNote(null);
    setPart(0);
    // The sender first, then anyone else who could read this message and may have it by now.
    const online = (state?.members ?? []).filter(m => m.online && !m.hasLeft && m.id !== myId && (!message.to || m.id === message.by || m.id === message.to)).map(m => m.id);
    const r = await window.crewsync.chatFiles.get({id: file.id, size: file.size, name: file.name}, [...online.filter(p => p === message.by), ...online.filter(p => p !== message.by)]);
    setPart(null);
    setIsHere(r.ok);
    if (!r.ok) setNote(r.error);
  };
  const save = async () => {
    const r = await window.crewsync.chatFiles.save({id: file.id, size: file.size, name: file.name});
    if (r.ok) setSaved(r.path ?? null);
    else if (r.error) setNote(r.error);
  };
  return (
    <VStack gap={1}>
      {file.caption && <Text style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{file.caption}</Text>}
      <Card padding={3} style={{maxWidth: 420}} data-chat-file={file.id}>
        <VStack gap={2}>
          <VStack gap={0}>
            <Text weight="semibold" style={{overflowWrap: 'anywhere'}}>{file.name}</Text>
            <Text type="supporting" color="secondary">{`${fileSize(file.size)}${isHere ? ' · on this laptop' : ''}`}</Text>
          </VStack>
          {!isMine && runsWhenOpened(file.name) && <Text type="supporting" color="secondary">This kind of file can run a program. Only open it if you expected it.</Text>}
          {part !== null && <ProgressBar label="Getting the file" isLabelHidden value={Math.round(part * 100)} />}
          {note && <Text type="supporting" color="secondary">{note}</Text>}
          <HStack gap={2}>
            {isHere ? <Button label="Save as…" size="sm" onClick={() => void save()} /> : <Button label="Get it" size="sm" isLoading={part !== null} onClick={() => void get()} />}
            {saved && <Button label="Show in folder" size="sm" variant="ghost" onClick={() => void window.crewsync.chatFiles.show(saved)} />}
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

/** The card for a message that names a file, or else the message as it is. */
export function FileOr({message, state, myId, children}: {message: ChatMessage; state: RoomState | null; myId: string | undefined; children: ReactNode}) {
  const [laptop] = useLaptopSettings();
  const f = readChatFileText(message.text);
  if (!f) return children;
  if (laptop && !laptop.sendFiles) return <Text>{`${f.caption} ${f.name} (files in chat are switched off in App settings)`.trim()}</Text>;
  return <FileCard key={f.id} file={f} message={message} state={state} myId={myId} />;
}
