// CrewSync's tray icon: the logo, with an amber dot while something waits for you.
import {nativeImage} from 'electron';
import {TRAY_PICTURE} from './tray-picture';

export function trayIcon(needsYou: boolean) {
  const size = 32;
  const px = nativeImage.createFromDataURL(TRAY_PICTURE).toBitmap();
  const circle = (cx: number, cy: number, r: number, [red, green, blue]: number[]) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const cover = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
        if (!cover) continue;
        const i = (y * size + x) * 4;
        // Bitmaps are blue, green, red, alpha, with the colour already multiplied by alpha.
        px[i] = px[i] * (1 - cover) + blue * cover;
        px[i + 1] = px[i + 1] * (1 - cover) + green * cover;
        px[i + 2] = px[i + 2] * (1 - cover) + red * cover;
        px[i + 3] = px[i + 3] * (1 - cover) + 255 * cover;
      }
    }
  };
  if (needsYou) circle(25, 25, 6, [240, 170, 50]);
  return nativeImage.createFromBitmap(px, {width: size, height: size, scaleFactor: 2});
}
