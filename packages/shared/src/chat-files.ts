// Files in chat. As with pictures, the message only names the file: the file goes from laptop to laptop when
// someone presses "Get it", in pieces the receiver asks for one by one, so the relay never keeps it.
// The id is the start of the file's sha256, so nobody can swap a file for another.

export const CHAT_FILE_LIMIT = 25_000_000; // bytes
export const CHAT_FILE_CHUNK = 192_000;

export type ChatFileRef = {id: string; size: number; name: string};
export type ChatFilePayload =
  | {kind: 'cf_ask'; id: string; chunk: number}
  | {kind: 'cf'; id: string; chunk: number; data: string}
  | {kind: 'cf_no'; id: string}; // this laptop does not have it

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const isSize = (n: number) => Number.isInteger(n) && n > 0 && n <= CHAT_FILE_LIMIT;
export const chatFileChunks = (size: number) => Math.ceil(size / CHAT_FILE_CHUNK);

/** Checks a message from another laptop; null unless it is one of ours and well-formed. */
export function parseChatFilePayload(raw: unknown): ChatFilePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!isId(m.id)) return null;
  if (m.kind === 'cf_no') return {kind: 'cf_no', id: m.id};
  if ((m.kind !== 'cf_ask' && m.kind !== 'cf') || !Number.isInteger(m.chunk)) return null;
  const chunk = m.chunk as number;
  if (chunk < 0 || chunk >= chatFileChunks(CHAT_FILE_LIMIT)) return null;
  if (m.kind === 'cf_ask') return {kind: 'cf_ask', id: m.id, chunk};
  if (typeof m.data !== 'string' || m.data.length > CHAT_FILE_CHUNK * 1.4) return null;
  return {kind: 'cf', id: m.id, chunk, data: m.data};
}

/** A name that is only a name: no folders, nothing Windows trips over, and nothing that hides its real ending. */
export function cleanFileName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? '';
  const safe = last
    // Control characters, and the ones that turn text around so "exe.gpj" reads as "jpg.exe".
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[<>:"|?*[\]]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
  const cut = safe.length <= 100 ? safe : `${safe.slice(0, 80)}~${safe.slice(-19)}`;
  if (!cut) return 'file';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cut) ? `_${cut}` : cut;
}

/** The chat text for a file. Older apps show it as it is. */
export const chatFileText = (f: ChatFileRef, caption = '') => `${caption.trim()} [file ${f.id} ${f.size} ${cleanFileName(f.name)}]`.trim();

export function readChatFileText(text: string): (ChatFileRef & {caption: string}) | null {
  const m = text.match(/^([\s\S]*?)\s*\[file ([0-9a-f]{32}) (\d{1,9}) ([^[\]\r\n]{1,120})\]$/);
  return m && isSize(Number(m[3])) ? {id: m[2], size: Number(m[3]), name: cleanFileName(m[4]), caption: m[1]} : null;
}

export const isChatFileRef = (v: unknown): v is ChatFileRef => {
  const f = v as ChatFileRef | null;
  return !!f && typeof f === 'object' && isId(f.id) && isSize(f.size) && typeof f.name === 'string';
};

export const fileSize = (n: number) => (n < 1000 ? `${n} bytes` : n < 1_000_000 ? `${Math.round(n / 1000)} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

/** Files that run when opened: the receiver is told so before saving one. */
export const runsWhenOpened = (name: string) => /\.(exe|msi|msix|appx|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|reg|lnk|url|jar|sh|command|app|dmg|pkg|deb|rpm|appimage|scpt|workflow|docm|xlsm|pptm|iso|img|vhdx?)$/i.test(name);
