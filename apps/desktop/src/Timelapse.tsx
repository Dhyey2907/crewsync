// How the project grew, played back from its Git history: files light up as they are made and changed, with who did
// it. Can be saved as a video. Drawn and recorded on this laptop.
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import type {Step} from '../electron/explore';

const W = 1280;
const H = 720;
const SECONDS = 24;
const MAX_FILES = 700;
const style: CSSProperties = {width: '100%', height: 'auto', display: 'block', borderRadius: 'var(--radius-container)', border: '1px solid var(--color-border)'};
const HUES = ['#7c6cf0', '#3f9c6d', '#d0803a', '#c4577a', '#3b86c8', '#9a8b2f', '#4aa3a0', '#a35fc0'];

type Film = {steps: Step[]; spots: Map<string, {x: number; y: number}>; size: number; color: (by: string) => string; people: string[]};

/** Every file gets one place for the whole film, folder by folder, so nothing jumps around. */
function prepare(steps: Step[]): Film {
  const all = [...new Set(steps.flatMap(s => s.add.concat(s.touched)))].sort().slice(0, MAX_FILES);
  const area = {x: 60, y: 130, w: W - 120, h: H - 260};
  const cols = Math.max(1, Math.ceil(Math.sqrt((all.length * area.w) / area.h)));
  const cell = Math.min(area.w / cols, area.h / Math.max(1, Math.ceil(all.length / cols)), 60);
  const spots = new Map(all.map((f, i) => [f, {x: area.x + (i % cols) * cell, y: area.y + Math.floor(i / cols) * cell}]));
  const count = new Map<string, number>();
  for (const s of steps) count.set(s.by, (count.get(s.by) ?? 0) + 1);
  const people = [...count].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  return {steps, spots, size: Math.max(3, cell - Math.max(2, cell * 0.14)), color: by => HUES[people.indexOf(by) % HUES.length], people};
}

function draw(g: CanvasRenderingContext2D, film: Film, t: number) {
  const {steps, spots, size, color, people} = film;
  const pos = t * steps.length;
  const now = Math.min(steps.length - 1, Math.floor(pos));
  const alive = new Map<string, {by: string; when: number}>();
  for (let i = 0; i <= now; i++) {
    const s = steps[i];
    for (const f of s.add.concat(s.touched)) alive.set(f, {by: s.by, when: i});
    for (const f of s.gone) alive.delete(f);
  }
  g.fillStyle = '#262523';
  g.fillRect(0, 0, W, H);
  const glowFor = Math.max(1, steps.length / 40);
  for (const [f, a] of alive) {
    const p = spots.get(f);
    if (!p) continue;
    g.globalAlpha = Math.max(0.28, 1 - (pos - a.when) / (glowFor * 2.5));
    g.fillStyle = color(a.by);
    g.fillRect(p.x, p.y, size, size);
  }
  g.globalAlpha = 1;
  const s = steps[now];
  const font = 'system-ui, "Segoe UI", sans-serif';
  g.fillStyle = '#f2efe9';
  g.font = `600 30px ${font}`;
  g.fillText(new Date(s.at).toLocaleDateString(undefined, {day: 'numeric', month: 'long', year: 'numeric'}), 60, 66);
  g.font = `20px ${font}`;
  g.fillStyle = '#b9b4aa';
  g.fillText(`${s.by}: ${s.text}`.slice(0, 100), 60, 100);
  g.textAlign = 'right';
  g.fillText(`${alive.size === 1 ? '1 file' : `${alive.size} files`}, change ${now + 1} of ${steps.length}`, W - 60, 66);
  g.textAlign = 'left';
  let x = 60;
  for (const p of people.slice(0, 6)) {
    g.fillStyle = color(p);
    g.fillRect(x, H - 78, 14, 14);
    g.fillStyle = '#b9b4aa';
    g.fillText(p.slice(0, 20), x + 22, H - 64);
    x += g.measureText(p.slice(0, 20)).width + 56;
  }
  g.fillStyle = '#4a4843';
  g.fillRect(60, H - 34, W - 120, 4);
  g.fillStyle = '#f2efe9';
  g.fillRect(60, H - 34, (W - 120) * Math.min(1, t), 4);
}

export default function Timelapse() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [film, setFilm] = useState<Film | null | 'loading'>('loading');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const at = useRef(0);
  useEffect(() => {
    void window.crewsync.explore.growth().then(steps => {
      const used = (steps ?? []).filter(s => s.add.length || s.touched.length || s.gone.length);
      setFilm(used.length > 1 ? prepare(used) : null);
    });
  }, []);
  const ready = film && film !== 'loading' ? film : null;
  const seconds = ready ? Math.min(SECONDS, Math.max(6, ready.steps.length / 4)) : 0;

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!ready || !g) return;
    draw(g, ready, at.current || 1);
    if (!isPlaying) return;
    let last = performance.now();
    let id = 0;
    const tick = (now: number) => {
      at.current = Math.min(1, at.current + Math.max(0, now - last) / 1000 / seconds); // the first frame can be stamped before the click
      last = now;
      draw(g, ready, at.current);
      if (at.current < 1) id = requestAnimationFrame(tick);
      else (setIsPlaying(false), (at.current = 0));
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [ready, isPlaying, seconds]);

  const save = async () => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g || !ready) return;
    setIsPlaying(false);
    setIsSaving(true);
    setSaid(null);
    const stream = c.captureStream(30);
    const type = ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t))!;
    const rec = new MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 5_000_000});
    const parts: Blob[] = [];
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const stopped = new Promise<void>(ok => (rec.onstop = () => ok()));
    rec.start(500);
    const from = performance.now();
    // A timer, not animation frames: those pause when the window is covered, and the video would stand still.
    await new Promise<void>(ok => {
      const t = setInterval(() => {
        const p = (performance.now() - from) / 1000 / seconds;
        draw(g, ready, Math.min(1, p));
        if (p < 1.06) return; // the last picture stays a moment
        clearInterval(t);
        ok();
      }, 33);
    });
    rec.stop();
    await stopped;
    stream.getTracks().forEach(t => t.stop());
    const r = await window.crewsync.explore.saveVideo(new Uint8Array(await new Blob(parts).arrayBuffer()), type.startsWith('video/mp4') ? 'mp4' : 'webm');
    setIsSaving(false);
    if (r.ok) setSaid(`Saved as ${r.file}`);
    else if (r.error) setSaid(r.error);
  };

  if (film === 'loading') return <Text color="secondary">Reading the history…</Text>;
  if (!ready) return <Text color="secondary">The timelapse is made from the project's Git history. It needs at least two commits.</Text>;
  return (
    <VStack gap={4}>
      <canvas ref={canvas} width={W} height={H} style={style} role="img" aria-label={`The project growing over ${ready.steps.length} changes by ${ready.people.join(', ')}`} />
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button label={isPlaying ? 'Pause' : 'Play'} size="sm" variant="primary" isDisabled={isSaving} onClick={() => setIsPlaying(p => !p)} />
        <Button label={isSaving ? `Recording, about ${Math.round(seconds)} seconds…` : 'Save as video…'} size="sm" isDisabled={isSaving} onClick={() => void save()} />
        <StackItem size="fill" style={{overflowWrap: 'anywhere'}}>
          {said && <Text type="supporting" color="secondary">{said}</Text>}
        </StackItem>
      </HStack>
    </VStack>
  );
}
