// The image shelf: logos and pictures for every AI in the room. The room keeps only the names; the pictures go
// from laptop to laptop and lie in .crewsync/shelf on each.
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {PICTURE_LIMIT, SHELF_LIMIT, type ClientMessage, type RoomState} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

const css: Record<string, CSSProperties> = {
  grid: {display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 'var(--spacing-4)'},
  card: {border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)', padding: 'var(--spacing-3)', background: 'var(--color-background-card)', minWidth: 0},
  picture: {width: '100%', height: 120, objectFit: 'contain', display: 'block'},
  none: {height: 120, display: 'grid', placeItems: 'center', textAlign: 'center'},
};
type Here = Record<string, {src: string; path: string}>;
let lastHere: Here = {};
const watchers = new Set<(h: Here) => void>();

/** Keeps this laptop's copies up to date, whichever page is open. */
export function useShelf(state: RoomState | null, myId: string | undefined) {
  const [s] = useLaptopSettings();
  const items = state && s?.shelf ? (state.extras?.shelf ?? []) : null;
  const online = (state?.members ?? []).filter(m => m.online && m.id !== myId).map(m => m.id);
  // Again when someone comes online: they may have what is missing.
  const key = items && JSON.stringify([state!.roomId, items.map(i => [i.id, i.name]), items.every(i => lastHere[i.id]) ? 0 : online]);
  useEffect(() => {
    if (!items) return;
    void window.crewsync.shelf.sync(items, online).then(h => {
      lastHere = h;
      for (const w of watchers) w(h);
    }).catch(() => {}); // tried again with the next change
  }, [key]);
}

const read = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => no(r.error);
  r.readAsDataURL(f);
});
/** Always drawn again: a photo straight from a phone can carry the place it was taken. */
async function ready(f: File): Promise<ArrayBuffer> {
  const img = new Image();
  img.src = await read(f);
  await img.decode();
  for (let most = 2048; most >= 200; most /= 2) {
    const [w, h] = [img.naturalWidth || 512, img.naturalHeight || 512];
    const k = f.type === 'image/svg+xml' ? Math.min(1024, most) / Math.max(w, h) : Math.min(1, most / Math.max(w, h));
    const c = document.createElement('canvas');
    [c.width, c.height] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>(ok => c.toBlob(ok, f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92));
    if (b && b.size <= PICTURE_LIMIT) return b.arrayBuffer();
  }
  throw new Error('too big');
}

type Props = {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean};
export default function ShelfPanel({state, myId, canSend, send}: Props) {
  const [here, setHere] = useState(lastHere);
  const [chosen, setChosen] = useState<{data: ArrayBuffer; src: string} | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    watchers.add(setHere);
    setHere(lastHere);
    return () => void watchers.delete(setHere);
  }, []);
  const items = state.extras?.shelf ?? [];
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setNote(null);
    try {
      const data = await ready(f);
      setChosen({data, src: await read(new File([data], 'x', {type: new Uint8Array(data)[0] === 0xff ? 'image/jpeg' : 'image/png'}))});
      setName(f.name.replace(/\.[^.]+$/, '').slice(0, 60));
    } catch {
      setNote('That file could not be read as an image.');
    }
  };
  const add = async () => {
    const r = await window.crewsync.pictures.keep(chosen!.data);
    if (!r.ok) return setNote(r.error);
    if (send({type: 'shelf_add', id: r.id, name: name.trim()})) setChosen(null);
  };
  return (
    <VStack
      gap={4}
      onDragOver={e => canSend && e.preventDefault()}
      onDrop={e => {
        e.preventDefault();
        if (canSend && items.length < SHELF_LIMIT) void pick(e.dataTransfer.files[0]);
      }}
    >
      <Text color="secondary">Logos, icons and pictures for the project. Every AI in the room can look at them and use them. Drop one here to add it.</Text>
      <input ref={input} type="file" accept="image/*" hidden aria-label="Image file" onChange={e => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      {chosen ? (
        <HStack gap={3} vAlign="end" wrap="wrap">
          <img src={chosen.src} alt="" style={{width: 64, height: 64, objectFit: 'contain'}} />
          <StackItem size="fill" style={{minWidth: 200}}>
            <TextInput label="Name" value={name} onChange={v => setName(v.slice(0, 60))} />
          </StackItem>
          <Button label="Put it on the shelf" variant="primary" isDisabled={!canSend || !name.trim()} onClick={() => void add()} />
          <Button label="Cancel" variant="ghost" onClick={() => setChosen(null)} />
        </HStack>
      ) : (
        <HStack gap={3} vAlign="center">
          <Button label="Add an image…" isDisabled={!canSend || items.length >= SHELF_LIMIT} onClick={() => input.current?.click()} />
          {note && <Text type="supporting" color="secondary">{note}</Text>}
        </HStack>
      )}
      <div style={css.grid}>
        {items.map(i => (
          <VStack key={i.id} gap={2} style={css.card}>
            {here[i.id] ? <img src={here[i.id].src} alt={i.name} style={css.picture} /> : <div style={css.none}><Text type="supporting" color="secondary">Comes when someone who has it is online</Text></div>}
            <Text weight="semibold" maxLines={1}>{i.name}</Text>
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <Text type="supporting" color="secondary" maxLines={1}>{i.by === myId ? 'From you' : `From ${state.members.find(m => m.id === i.by)?.name ?? 'someone who left'}`}</Text>
              </StackItem>
              {(i.by === myId || state.host === myId) && <Button label={`Remove ${i.name}`} size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'shelf_remove', id: i.id})}>Remove</Button>}
            </HStack>
          </VStack>
        ))}
      </div>
    </VStack>
  );
}
