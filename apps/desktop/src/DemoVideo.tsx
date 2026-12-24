// Records your running app as a short video with a title and captions, to show someone. Drawn on this laptop from
// pictures of the page only: nothing else on your screen gets in, and there is no sound.
import {useEffect, useRef, useState} from 'react';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {recordCanvas} from './recorder';

const W = 1280;
const H = 720;
const BAR = 88;
const TITLE_MS = 2200;
const MOST_MS = 5 * 60_000;
const FONT = 'system-ui, "Segoe UI", sans-serif';

/** The words cut into lines that fit, two at most. */
export function wrap(text: string, fits: (s: string) => boolean, most = 2): string[] {
  const lines: string[] = [];
  let now = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = now ? `${now} ${word}` : word;
    if (!now || fits(next)) now = next;
    else (lines.push(now), (now = word));
  }
  if (now) lines.push(now);
  return lines.length > most ? [...lines.slice(0, most - 1), `${lines[most - 1]}…`] : lines;
}
/** The page as big as fits, in the middle. */
export function place(w: number, h: number, room: {w: number; h: number}) {
  const k = Math.min(room.w / w, room.h / h);
  return {x: (room.w - w * k) / 2, y: (room.h - h * k) / 2, w: w * k, h: h * k, k};
}

type Shot = {img: ImageBitmap; w: number; h: number; pointer: {x: number; y: number} | null; clicked: number | null};

function draw(g: CanvasRenderingContext2D, shot: Shot | null, title: string | null, caption: string) {
  g.fillStyle = '#262523';
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  if (title !== null) {
    g.fillStyle = '#f2efe9';
    g.font = `600 56px ${FONT}`;
    const lines = wrap(title, s => g.measureText(s).width < W - 160);
    lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + 18 + (i - (lines.length - 1) / 2) * 68));
    return;
  }
  if (shot) {
    const p = place(shot.w, shot.h, {w: W, h: H - BAR});
    g.drawImage(shot.img, p.x, p.y, p.w, p.h);
    if (shot.pointer) {
      const [x, y] = [p.x + shot.pointer.x * p.k, p.y + shot.pointer.y * p.k];
      g.beginPath();
      g.arc(x, y, shot.clicked !== null && shot.clicked < 450 ? 20 : 9, 0, Math.PI * 2);
      g.fillStyle = 'rgba(109, 40, 217, .35)';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#6d28d9';
      g.stroke();
    }
  }
  if (!caption) return;
  g.fillStyle = '#f2efe9';
  g.font = `500 28px ${FONT}`;
  const lines = wrap(caption, s => g.measureText(s).width < W - 120);
  lines.forEach((l, i) => g.fillText(l, W / 2, H - BAR / 2 + 10 + (i - (lines.length - 1) / 2) * 34));
}

export default function DemoVideo({name, onBusy, say}: {name: string; onBusy: (isBusy: boolean) => void; say: (t: string) => void}) {
  const [title, setTitle] = useState(name);
  const [script, setScript] = useState('');
  const [state, setState] = useState<'ready' | 'on' | 'saving'>('ready');
  const [at, setAt] = useState(-1);
  const [seconds, setSeconds] = useState(0);
  const lines = script.split('\n').map(l => l.trim()).filter(Boolean);
  const caption = useRef('');
  caption.current = lines[at] ?? '';
  const stop = useRef<(() => void) | null>(null);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      stop.current?.();
      onBusy(false);
    };
  }, []);

  const record = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d')!;
    setAt(-1);
    setSeconds(0);
    setState('on');
    onBusy(true);
    const opening = title.trim();
    draw(g, null, opening || null, '');
    const rec = recordCanvas(canvas, 4_000_000);
    await rec.add();
    let isOver = false;
    stop.current = () => (isOver = true);
    let shot: Shot | null = null;
    let pictures = 0;
    while (!isOver) {
      const begun = performance.now();
      const ms = rec.ms();
      if (ms > MOST_MS) break;
      setSeconds(Math.floor(ms / 1000));
      const f = await Promise.race([window.crewsync.appTools.frame(), new Promise<null>(r => setTimeout(r, 700, null))]);
      if (f) {
        const img = await createImageBitmap(new Blob([f.jpeg as BlobPart], {type: 'image/jpeg'})).catch(() => null);
        if (img) {
          shot?.img.close();
          shot = {img, w: f.width, h: f.height, pointer: f.pointer, clicked: f.clicked};
          pictures++;
        }
      }
      draw(g, shot, opening && ms < TITLE_MS ? opening : null, caption.current);
      await rec.add();
      await new Promise(r => setTimeout(r, Math.max(15, 80 - (performance.now() - begun))));
    }
    const video = await rec.stop();
    shot?.img.close();
    stop.current = null;
    if (isGone.current) return;
    setState('saving');
    const r = pictures ? await window.crewsync.explore.saveVideo(video.data, video.kind, 'demo') : {ok: false, error: 'There was nothing to see of your app, so no video was made'};
    if (isGone.current) return;
    setState('ready');
    onBusy(false);
    if (r.ok && 'file' in r) say(`Video saved as ${r.file}`);
    else if (r.error) say(r.error);
  };

  if (state !== 'ready')
    return (
      <>
        <Text>{state === 'saving' ? 'Saving the video…' : `Recording, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</Text>
        <Text type="supporting" color="secondary">Use your app as you want to show it. Stay on this page until you stop.</Text>
        {lines.length > 0 && <Text style={{overflowWrap: 'anywhere'}}>{caption.current ? `Caption now: ${caption.current}` : 'No caption now'}</Text>}
        {at + 1 < lines.length && <Button label="Next caption" isDisabled={state === 'saving'} onClick={() => setAt(at + 1)} />}
        {at + 1 >= lines.length && caption.current && <Button label="Hide the caption" onClick={() => setAt(lines.length)} />}
        <Button label="Stop and save…" variant="primary" isDisabled={state === 'saving'} onClick={() => stop.current?.()} />
      </>
    );
  return (
    <>
      <Text type="supporting" color="secondary">Records only this page, without sound. Five minutes at most.</Text>
      <TextInput label="Title at the start" value={title} onChange={setTitle} />
      <TextArea label="Captions, one on each line" description="While recording, a button shows the next one." rows={5} value={script} onChange={setScript} />
      <Button label="Start recording" variant="primary" onClick={() => void record()} />
    </>
  );
}
