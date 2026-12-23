// CrewSync's tray icon, drawn here so it needs no picture file in the installer: two people in the
// accent colour, with an amber dot while something waits for you.
import {nativeImage} from 'electron';

export function trayIcon(needsYou: boolean) {
  const size = 32;
  const px = Buffer.alloc(size * size * 4);
  const circle = (cx: number, cy: number, r: number, [red, green, blue]: number[], inside: (x: number, y: number) => boolean = () => true) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cover = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
        if (!cover || !inside(x, y)) continue;
        const i = (y * size + x) * 4;
        // Bitmaps are blue, green, red, alpha, with the colour already multiplied by alpha.
        px[i] = px[i] * (1 - cover) + blue * cover;
        px[i + 1] = px[i + 1] * (1 - cover) + green * cover;
        px[i + 2] = px[i + 2] * (1 - cover) + red * cover;
        px[i + 3] = px[i + 3] * (1 - cover) + 255 * cover;
      }
    }
  };
  const above = (_x: number, y: number) => y < 28;
  circle(21, 10, 5, [176, 174, 250]);
  circle(21, 26, 9, [176, 174, 250], above);
  circle(11, 11, 6, [142, 140, 247]);
  circle(11, 28, 10, [142, 140, 247], above);
  if (needsYou) circle(25, 25, 6, [240, 170, 50]);
  return nativeImage.createFromBitmap(px, {width: size, height: size, scaleFactor: 2});
}
