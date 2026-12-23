// QR codes made on this laptop: what they hold (a one-time code) never goes to a QR website.
// Byte mode, error correction M, versions 1 to 10 (up to 213 bytes, far more than our links need).

// Per version: error correction bytes per block, then blocks as [count, data bytes in each].
const VERSIONS: Array<{ec: number; blocks: Array<[number, number]>; align: number[]}> = [
  {ec: 10, blocks: [[1, 16]], align: []},
  {ec: 16, blocks: [[1, 28]], align: [6, 18]},
  {ec: 26, blocks: [[1, 44]], align: [6, 22]},
  {ec: 18, blocks: [[2, 32]], align: [6, 26]},
  {ec: 24, blocks: [[2, 43]], align: [6, 30]},
  {ec: 16, blocks: [[4, 27]], align: [6, 34]},
  {ec: 18, blocks: [[4, 31]], align: [6, 22, 38]},
  {ec: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42]},
  {ec: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46]},
  {ec: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50]},
];

// Arithmetic in GF(256) with the QR polynomial.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function errorCorrection(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = [...gen, 0];
    for (let j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], EXP[i]);
    gen = next;
  }
  const rest = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    if (f) for (let j = 0; j < gen.length; j++) rest[i + j] ^= mul(gen[j], f);
  }
  return rest.slice(data.length);
}

/** BCH check bits for the format and version information. */
function withCheck(value: number, poly: number, bits: number): number {
  const top = 31 - Math.clz32(poly);
  let v = value << bits;
  while (v && 31 - Math.clz32(v) >= top) v ^= poly << (31 - Math.clz32(v) - top);
  return (value << bits) | v;
}

const MASKS: Array<(r: number, c: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  r => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** How hard a pattern is to scan (the four rules of the standard); the mask with the least wins. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  let dark = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    let bits = '';
    for (let i = 0; i < n; i++) bits += get(i) ? '1' : '0';
    for (const p of ['10111010000', '00001011101']) for (let i = bits.indexOf(p); i >= 0; i = bits.indexOf(p, i + 1)) score += 40;
  };
  for (let i = 0; i < n; i++) {
    line(j => m[i][j]);
    line(j => m[j][i]);
  }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** The QR code for a text, as rows of dark (true) and light squares, without the quiet border. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const version = VERSIONS.findIndex((v, i) => v.blocks.reduce((s, [k, d]) => s + k * d, 0) >= bytes.length + (i >= 9 ? 3 : 2)) + 1;
  if (!version) throw new Error('Too long for a QR code');
  const {ec, blocks, align} = VERSIONS[version - 1];
  const capacity = blocks.reduce((s, [k, d]) => s + k * d, 0);

  // The data: mode, length, bytes, end marker, padding.
  let bits = '0100' + bytes.length.toString(2).padStart(version >= 10 ? 16 : 8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, capacity * 8 - bits.length));
  bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const data = (bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2));
  for (let i = 0; data.length < capacity; i++) data.push(i % 2 ? 0x11 : 0xec);

  // Split into blocks, add error correction, and interleave.
  const parts: Array<{d: number[]; e: number[]}> = [];
  let at = 0;
  for (const [count, size] of blocks)
    for (let i = 0; i < count; i++) {
      const d = data.slice(at, (at += size));
      parts.push({d, e: errorCorrection(d, ec)});
    }
  const out: number[] = [];
  for (let i = 0; i < Math.max(...parts.map(p => p.d.length)); i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]);
  for (let i = 0; i < ec; i++) for (const p of parts) out.push(p.e[i]);

  // The fixed patterns.
  const n = 17 + version * 4;
  const grid: Array<Array<boolean | null>> = Array.from({length: n}, () => new Array<boolean | null>(n).fill(null));
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        if (r0 + r < 0 || r0 + r >= n || c0 + c < 0 || c0 + c >= n) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        grid[r0 + r][c0 + c] = ring !== 2 && ring !== 4;
      }
  };
  finder(0, 0);
  finder(0, n - 7);
  finder(n - 7, 0);
  for (const r of align)
    for (const c of align) {
      if (grid[r][c] !== null) continue; // under a finder pattern
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) grid[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1;
    }
  for (let i = 8; i < n - 8; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  if (version >= 7) {
    const v = withCheck(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const on = ((v >> i) & 1) === 1;
      grid[Math.floor(i / 3)][n - 11 + (i % 3)] = on;
      grid[n - 11 + (i % 3)][Math.floor(i / 3)] = on;
    }
  }
  const format = (mask: number, g: Array<Array<boolean | null>>) => {
    const f = withCheck(mask, 0x537, 10) ^ 0x5412; // error correction M is 00
    for (let i = 0; i < 15; i++) {
      const on = ((f >> i) & 1) === 1;
      if (i < 6) g[i][8] = on;
      else if (i < 8) g[i + 1][8] = on;
      else if (i === 8) g[8][7] = on;
      else g[8][14 - i] = on;
      if (i < 8) g[8][n - 1 - i] = on;
      else g[n - 15 + i][8] = on;
    }
    g[n - 8][8] = true;
  };
  format(0, grid); // reserves the places

  // The data, in columns of two from the right, up and down, skipping the fixed patterns.
  const free: Array<[number, number]> = [];
  let up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - i : i;
      if (grid[r][c] === null) free.push([r, c]);
    }
    up = !up;
  }
  let best: boolean[][] | null = null;
  let least = Infinity;
  MASKS.forEach((mask, id) => {
    const g = grid.map(row => [...row]);
    free.forEach(([r, c], i) => (g[r][c] = (((out[i >> 3] ?? 0) >> (7 - (i % 8))) & 1) === 1 !== mask(r, c)));
    format(id, g);
    const score = penalty(g as boolean[][]);
    if (score < least) {
      least = score;
      best = g as boolean[][];
    }
  });
  return best!;
}

/** The dark squares as one SVG path, with the four-square quiet border scanners need. */
export function qrPath(text: string): {size: number; path: string} {
  const m = qrMatrix(text);
  let path = '';
  m.forEach((row, r) => row.forEach((on, c) => on && (path += `M${c + 4} ${r + 4}h1v1h-1z`)));
  return {size: m.length + 8, path};
}
