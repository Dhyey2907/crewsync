// A small profile photo and a short status. The room state only carries the status and the photo's
// version; the picture itself is asked for once per version, so the state stays small.

export const STATUS_MAX = 60;
export const PHOTO_SIDE = 128; // pixels, square
/** Largest photo as base64 text (about 18 KB of picture). */
export const PHOTO_MAX = 24_000;
/** Most photos one room keeps. */
export const PHOTO_LIMIT = 60;

export type ProfileMessage =
  | {type: 'set_status'; text: string | null}
  | {type: 'set_photo'; data: string | null} // base64 JPEG
  | {type: 'get_photo'; member: string};
export type PhotoMessage = {type: 'photo'; member: string; photo: string; data: string};

export function parseProfileMessage(m: Record<string, unknown>): ProfileMessage | null {
  switch (m.type) {
    case 'set_status': {
      if (m.text === null) return {type: 'set_status', text: null};
      if (typeof m.text !== 'string' || m.text.length > STATUS_MAX) return null;
      return {type: 'set_status', text: m.text.trim() || null};
    }
    case 'set_photo':
      if (m.data === null) return {type: 'set_photo', data: null};
      return typeof m.data === 'string' && m.data.length <= PHOTO_MAX ? {type: 'set_photo', data: m.data} : null;
    case 'get_photo':
      return typeof m.member === 'string' && m.member.length <= 64 ? {type: 'get_photo', member: m.member} : null;
    default:
      return null;
  }
}

/**
 * Is this a small plain JPEG and nothing else? Checked by the relay when it arrives and by each laptop
 * before showing it. Refuses every part that can hold hidden data: Exif (location, camera), comments,
 * colour profiles, and anything after the end of the picture. Returns what is wrong, or null.
 */
export function photoProblem(base64: string): string | null {
  if (base64.length > PHOTO_MAX) return 'the photo is too big';
  if (!base64 || base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return 'that is not a picture';
  const text = atob(base64);
  const byte = (i: number) => text.charCodeAt(i); // NaN past the end
  const end = text.length;
  if (byte(0) !== 0xff || byte(1) !== 0xd8) return 'that is not a picture';
  let at = 2;
  let hasSize = false;
  let hasPicture = false;
  while (at < end) {
    if (byte(at) !== 0xff) return 'the picture is damaged';
    const marker = byte(at + 1);
    if (marker === 0xd9) {
      if (at + 2 !== end) return 'the picture has something hidden after it';
      return hasSize && hasPicture ? null : 'the picture is damaged';
    }
    const length = byte(at + 2) * 256 + byte(at + 3);
    if (!(length >= 2) || at + 2 + length > end) return 'the picture is damaged';
    if (marker === 0xe0) {
      if (length !== 16 || text.slice(at + 4, at + 9) !== 'JFIF\0') return 'the picture has hidden data in it';
    } else if (marker === 0xc0 || marker === 0xc2) {
      const height = byte(at + 5) * 256 + byte(at + 6);
      const width = byte(at + 7) * 256 + byte(at + 8);
      if (!(width >= 1 && width <= PHOTO_SIDE && height >= 1 && height <= PHOTO_SIDE)) return 'the photo is too big';
      hasSize = true;
    } else if (marker !== 0xdb && marker !== 0xc4 && marker !== 0xdd && marker !== 0xda) {
      return 'the picture has hidden data in it';
    }
    at += 2 + length;
    if (marker === 0xda) {
      // The picture itself: runs until the next marker (FF 00 and FF D0-D7 belong to it).
      hasPicture = true;
      while (at < end && !(byte(at) === 0xff && byte(at + 1) !== 0 && !(byte(at + 1) >= 0xd0 && byte(at + 1) <= 0xd7))) at++;
    }
  }
  return 'the picture is damaged';
}

/**
 * The same JPEG without the extra parts a program may add to it (Chromium puts a colour profile in every one
 * it makes). Keeps only what draws the picture; `photoProblem` still checks the result.
 */
export function plainJpeg(bytes: Uint8Array): Uint8Array {
  const kept: number[] = [bytes[0], bytes[1]];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const marker = bytes[at + 1];
    const next = at + 2 + bytes[at + 2] * 256 + bytes[at + 3];
    const isExtra = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isExtra) for (let i = at; i < next && i < bytes.length; i++) kept.push(bytes[i]);
    at = next;
  }
  for (; at < bytes.length; at++) kept.push(bytes[at]);
  return Uint8Array.from(kept);
}
