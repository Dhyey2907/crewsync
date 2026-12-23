// Teammates' photos on this laptop: asked for once per version, checked, and kept in memory only.
// Also makes a chosen picture ready to share: small, square, and without its hidden data.
import {useEffect, useRef, useSyncExternalStore} from 'react';
import {PHOTO_MAX, PHOTO_SIDE, photoProblem, plainJpeg, type ClientMessage, type PhotoMessage, type RoomState} from '@crewsync/shared';
import {usePref} from './chatPrefs';

let photos: Record<string, {photo: string; src: string}> = {};
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const change = (next: typeof photos) => {
  photos = next;
  for (const l of listeners) l();
};

export const photoSrc = (base64: string) => `data:image/jpeg;base64,${base64}`;

/** A photo arrived from the room. Shown only if it is a small plain picture. */
export function receivePhoto(m: PhotoMessage) {
  if (photoProblem(m.data)) return;
  change({...photos, [m.member]: {photo: m.photo, src: photoSrc(m.data)}});
}

/** This person's photo, or undefined (their initials show instead). */
export function usePhoto(id: string): string | undefined {
  const all = useSyncExternalStore(subscribe, () => photos);
  const on = usePref('profiles');
  return on ? all[id]?.src : undefined;
}

/** Ask for the photos this laptop doesn't have yet, and forget the ones that were taken away. */
export function useCrewPhotos(state: RoomState | null, connected: boolean, send: (m: ClientMessage) => boolean) {
  const on = usePref('profiles');
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!connected || !state) {
      asked.current.clear();
      return;
    }
    const gone = Object.keys(photos).filter(id => !state.members.some(m => m.id === id && m.photo));
    if (gone.length) change(Object.fromEntries(Object.entries(photos).filter(([id]) => !gone.includes(id))));
    if (!on) return;
    for (const m of state.members) {
      if (!m.photo || photos[m.id]?.photo === m.photo || asked.current.has(m.photo)) continue;
      asked.current.add(m.photo);
      send({type: 'get_photo', member: m.id});
    }
  }, [state, connected, on, send]);
}

const FILE_MAX = 30_000_000;

/**
 * The middle of the picture, redrawn small. Redrawing keeps only the pixels: where and when it was taken,
 * the camera and everything else in the file stays behind.
 */
export async function shrinkPhoto(file: File): Promise<{data: string} | {error: string}> {
  if (file.size > FILE_MAX) return {error: 'That file is too big. Pick a picture under 30 MB.'};
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    return {error: "That file isn't a picture CrewSync can read. Try a JPG or PNG."};
  }
  const canvas = new OffscreenCanvas(PHOTO_SIDE, PHOTO_SIDE);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white'; // behind see-through pictures
  ctx.fillRect(0, 0, PHOTO_SIDE, PHOTO_SIDE);
  ctx.imageSmoothingQuality = 'high';
  const side = Math.min(picture.width, picture.height);
  ctx.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, PHOTO_SIDE, PHOTO_SIDE);
  picture.close();
  for (const quality of [0.85, 0.7, 0.5, 0.3]) {
    const bytes = plainJpeg(new Uint8Array(await (await canvas.convertToBlob({type: 'image/jpeg', quality})).arrayBuffer()));
    const data = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
    if (data.length > PHOTO_MAX) continue;
    const problem = photoProblem(data);
    return problem ? {error: `This picture can't be used: ${problem}.`} : {data};
  }
  return {error: "This picture can't be made small enough. Try another one."};
}
