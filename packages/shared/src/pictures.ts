// Pictures in chat. The chat message only names the picture; the picture itself goes from laptop to laptop
// as peer messages when someone's CrewSync asks for it, so the relay never keeps it.
// The name is the start of the picture's sha256: nobody can swap a picture for another, and only people
// who can read the message know what to ask for.

export const PICTURE_LIMIT = 2_000_000; // bytes
export const PICTURE_CHUNK = 192_000;

export type PicturePayload =
  | {kind: 'pic_ask'; id: string}
  | {kind: 'pic'; id: string; chunk: number; chunks: number; data: string};

export const isPictureId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

/** Checks a message from another laptop; null unless it is one of ours and well-formed. */
export function parsePicturePayload(raw: unknown): PicturePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!isPictureId(m.id)) return null;
  if (m.kind === 'pic_ask') return {kind: 'pic_ask', id: m.id};
  if (m.kind !== 'pic' || !Number.isInteger(m.chunk) || !Number.isInteger(m.chunks)) return null;
  const [chunk, chunks] = [m.chunk as number, m.chunks as number];
  if (chunk < 0 || chunk >= chunks || chunks > Math.ceil(PICTURE_LIMIT / PICTURE_CHUNK)) return null;
  if (typeof m.data !== 'string' || m.data.length > PICTURE_CHUNK * 1.4) return null;
  return {kind: 'pic', id: m.id, chunk, chunks, data: m.data};
}

/** The chat text for a picture. Older apps show it as it is. */
export const pictureText = (id: string, caption: string) => `${caption.trim()} [picture ${id}]`.trim();

export function readPictureText(text: string): {id: string; caption: string} | null {
  const m = text.match(/^([\s\S]*?)\s*\[picture ([0-9a-f]{32})\]$/);
  return m ? {id: m[2], caption: m[1]} : null;
}

/** What kind of picture these bytes are, by how they start; null for anything else (SVG can carry scripts). */
export function pictureType(b: Uint8Array): 'png' | 'jpg' | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  return null;
}
