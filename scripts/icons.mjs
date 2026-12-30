// CrewSync's logo: two heads that share one prompt. This file is the drawing; run `node scripts/icons.mjs`
// after a change and it writes every size the app, the installers, the tray and the website use.
import sharp from 'sharp';
import {writeFileSync} from 'node:fs';

const INK = '#1C1F26', WHITE = '#FFFFFF', BLUE = '#4C8DFF';
const line = (d, colour, width) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const box = (x, y, w, h, r, colour) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${colour}"/>`;
const dot = (x, y, r, colour) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}"/>`;

const HEADS = [
  line('M65 25V16', BLUE, 5.5), dot(65, 14, 5.5, BLUE), box(42, 25, 48, 46, 13, BLUE), line('M70 55h11', WHITE, 7.5),
  box(6, 33, 58, 56, 18, INK), line('M35 38V28', WHITE, 5.5), dot(35, 26, 5.5, WHITE), box(10, 37, 50, 48, 14, WHITE), line('M28 50l13 11-13 11', INK, 7.5),
].join('');
// For the tray: too small for antennas, so the heads fill the square.
const SMALL = [
  box(0, 0, 100, 100, 22, INK), box(42, 13, 50, 54, 14, BLUE), line('M74 46h7', WHITE, 9),
  box(3, 26, 62, 66, 20, INK), box(8, 31, 52, 56, 15, WHITE), line('M27 46l14 13-14 13', INK, 10),
].join('');
const svg = (body, view = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${body}</svg>`;
const logo = svg(box(0, 0, 100, 100, 22, INK) + HEADS);
const at = path => new URL(`../${path}`, import.meta.url);
const png = (picture, size) => sharp(Buffer.from(picture), {density: (72 * size) / 100}).resize(size, size).png({compressionLevel: 9}).toBuffer();

writeFileSync(at('website/public/icon.svg'), `${logo}\n`);
// A phone rounds the corners itself.
writeFileSync(at('website/public/icon-180.png'), await png(svg(box(0, 0, 100, 100, 0, INK) + HEADS), 180));
writeFileSync(at('apps/desktop/build/icon.png'), await png(logo, 1024));
// Mac icons keep a clear edge around the square.
writeFileSync(at('apps/desktop/build/icon-mac.png'), await png(svg(box(0, 0, 100, 100, 22, INK) + HEADS, '-12 -12 124 124'), 1024));
writeFileSync(at('apps/desktop/electron/tray-picture.ts'), `// Made by scripts/icons.mjs: the logo at 32 pixels, for the tray.\nexport const TRAY_PICTURE = 'data:image/png;base64,${(await png(svg(SMALL), 32)).toString('base64')}';\n`);
// The Windows installer's own icon: a small list of sizes, then each picture.
const sizes = [16, 24, 32, 48, 64, 256], pictures = await Promise.all(sizes.map(n => png(n < 32 ? svg(SMALL) : logo, n)));
const list = Buffer.alloc(6 + 16 * sizes.length); list.writeUInt16LE(1, 2); list.writeUInt16LE(sizes.length, 4);
let from = list.length;
sizes.forEach((n, i) => {
  const at = 6 + 16 * i;
  list[at] = list[at + 1] = n % 256; list.writeUInt16LE(1, at + 4); list.writeUInt16LE(32, at + 6);
  list.writeUInt32LE(pictures[i].length, at + 8); list.writeUInt32LE(from, at + 12); from += pictures[i].length;
});
writeFileSync(at('apps/desktop/installer/peek.ico'), Buffer.concat([list, ...pictures]));
