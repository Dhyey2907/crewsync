// Your photo and status, and everyone's faces.
import {useState, type ComponentProps} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {TextInput} from '@astryxdesign/core/TextInput';
import {STATUS_MAX, type ClientMessage, type Member} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {photoSrc, shrinkPhoto, usePhoto} from './photos';
import {usePref} from './chatPrefs';

/** An Avatar with this person's photo when they shared one. */
export function CrewAvatar({id, ...rest}: {id: string} & Omit<ComponentProps<typeof Avatar>, 'id' | 'src'>) {
  return <Avatar {...rest} src={usePhoto(id)} />;
}

/** The status line on a card. */
export function StatusLine({member}: {member: Member}) {
  const on = usePref('profiles');
  return on && member.status ? <Text type="supporting">{member.status}</Text> : null;
}

/** On your own card: change your photo and status. */
export function MyProfileButton({member: me, canSend, send}: {member: Member; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined: leave it as it is
  const [error, setError] = useState<string | null>(null);
  const current = usePhoto(me.id);
  const secret = looksSecret(status);
  const open = () => {
    setStatus(me.status ?? '');
    setFile(null);
    setPhoto(undefined);
    setError(null);
    setIsOpen(true);
  };
  const pick = async (f: File | null) => {
    setFile(f);
    setError(null);
    setPhoto(undefined);
    if (!f) return;
    const r = await shrinkPhoto(f);
    if ('error' in r) setError(r.error);
    else setPhoto(r.data);
  };
  const save = () => {
    const text = status.trim();
    if (text !== (me.status ?? '') && !send({type: 'set_status', text: text || null})) return;
    if (photo !== undefined && !send({type: 'set_photo', data: photo})) return;
    setIsOpen(false);
  };
  const hasPhoto = photo !== undefined ? photo !== null : !!me.photo;
  return (
    <>
      <Button label="Photo and status" size="sm" variant="ghost" isDisabled={!canSend} style={{flexShrink: 0}} onClick={open}>
        Edit
      </Button>
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={460} padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Your photo and status</Heading>
          <HStack gap={4} vAlign="center">
            <Avatar name={me.name} size={96} tooltip={false} src={photo ? photoSrc(photo) : photo === null ? undefined : current} />
            <VStack gap={2}>
              <FileInput label="Photo" value={file} accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" placeholder="Choose a picture" onChange={f => void pick(Array.isArray(f) ? (f[0] ?? null) : f)} />
              {hasPhoto && (
                <HStack>
                  <Button
                    label="Remove photo"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setFile(null);
                      setError(null);
                      setPhoto(null);
                    }}
                  />
                </HStack>
              )}
            </VStack>
          </HStack>
          {error && <Text>{error}</Text>}
          <Text type="supporting" color="secondary">
            Everyone in this room sees both. Your picture is made small on this laptop first, and where and when it was taken is left out.
          </Text>
          <TextInput label="Status" value={status} placeholder="Back at 6" onChange={v => setStatus(v.slice(0, STATUS_MAX))} />
          {secret && <Text>{`This looks like it contains ${secret}. Your status is shared, so leave it out.`}</Text>}
          <HStack gap={2}>
            <Button label="Save" variant="primary" isDisabled={!canSend || !!secret || !!error} onClick={save} />
            <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
