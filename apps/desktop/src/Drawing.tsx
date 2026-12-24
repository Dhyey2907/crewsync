// The drawing board: everyone in the room sketches on the same sheet. A picture of it is kept next to the project
// (.crewsync/drawing.png, never shared as a file) so this person's AI can look at it.
import {useEffect, useRef, useState, type CSSProperties, type PointerEvent} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DRAW_COLORS, DRAW_HEIGHT, DRAW_WIDTH, STROKE_POINTS, type ClientMessage, type DrawColor, type RoomState, type Stroke} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

type Tool = Stroke['tool'];
type Draft = Pick<Stroke, 'tool' | 'color' | 'points' | 'text'>;
const SHEET: CSSProperties = {width: '100%', height: 'auto', display: 'block', touchAction: 'none', cursor: 'crosshair', background: 'var(--color-background-card)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)'};
const token = (c: DrawColor) => (c === 'ink' ? 'var(--color-text-primary)' : `var(--color-icon-${c})`);
const NAMES: Record<DrawColor, string> = {ink: 'Ink', red: 'Red', green: 'Green', blue: 'Blue', orange: 'Orange'};
/** On paper, for the AI's picture: the same whatever this laptop's look is. */
const PAPER: Record<DrawColor, string> = {ink: '#22211f', red: '#b3261e', green: '#1a6b34', blue: '#0a56b8', orange: '#b25b00'};

/** Leaves out points that hardly change the line, so a long one still fits in a message. */
export function thin(points: number[], max = STROKE_POINTS): number[] {
  let step = 2;
  let out = points;
  while (out.length > max) {
    out = [];
    for (let i = 0; i < points.length; i += 2) {
      const n = out.length;
      const isEnd = i === points.length - 2;
      if (!n || isEnd || Math.hypot(points[i] - out[n - 2], points[i + 1] - out[n - 1]) >= step) out.push(points[i], points[i + 1]);
    }
    step *= 1.5;
  }
  return out;
}

function Shape({s}: {s: Draft}) {
  const [x1, y1, x2, y2] = s.points;
  const line = {stroke: token(s.color), strokeWidth: 4, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  if (s.tool === 'text') return <text x={x1} y={y1} fill={token(s.color)} fontSize={30} dominantBaseline="middle">{s.text}</text>;
  if (s.tool === 'box') return <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} rx={6} {...line} />;
  return <polyline points={s.points.join(' ')} {...line} />;
}

/** Keeps the AI's picture of the board fresh, whichever page is open. */
export function useDrawingPicture(state: RoomState | null) {
  const [settings] = useLaptopSettings();
  const strokes = state && settings?.drawing ? (state.extras?.drawing ?? []) : null;
  const key = strokes && `${state!.roomId}:${strokes.map(s => s.id).join()}`;
  useEffect(() => {
    if (!strokes) return;
    const timer = setTimeout(() => {
      if (!strokes.length) return void window.crewsync.drawing.keep(null);
      const c = document.createElement('canvas');
      [c.width, c.height] = [DRAW_WIDTH, DRAW_HEIGHT];
      const g = c.getContext('2d')!;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, DRAW_WIDTH, DRAW_HEIGHT);
      g.lineWidth = 4;
      g.lineCap = g.lineJoin = 'round';
      g.font = '30px system-ui, sans-serif';
      g.textBaseline = 'middle';
      for (const s of strokes) {
        const [x1, y1, x2, y2] = s.points;
        g.strokeStyle = g.fillStyle = PAPER[s.color];
        if (s.tool === 'text') g.fillText(s.text ?? '', x1, y1);
        else if (s.tool === 'box') g.strokeRect(x1, y1, x2 - x1, y2 - y1);
        else {
          g.beginPath();
          g.moveTo(x1, y1);
          for (let i = 2; i < s.points.length; i += 2) g.lineTo(s.points[i], s.points[i + 1]);
          g.stroke();
        }
      }
      c.toBlob(b => b && void b.arrayBuffer().then(a => window.crewsync.drawing.keep(new Uint8Array(a))), 'image/png');
    }, 300);
    return () => clearTimeout(timer);
  }, [key]);
}

type Props = {state: RoomState | null; myId: string | undefined; canSend: boolean; send: (m: ClientMessage) => boolean; onAi: (text: string) => void};
export default function DrawingPage({state, myId, canSend, send, onAi}: Props) {
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<DrawColor>('ink');
  const [words, setWords] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const sheet = useRef<SVGSVGElement>(null);
  const strokes = state?.extras?.drawing ?? [];
  // Until the room has my newest line, keep showing it, so it doesn't blink.
  const [pending, setPending] = useState<Draft | null>(null);
  useEffect(() => setPending(null), [strokes.length]);
  if (!state || !myId) return <VStack padding={4}><Text color="secondary">Join a room first. The board is shared with everyone in it.</Text></VStack>;

  const at = (e: PointerEvent): [number, number] => {
    const r = sheet.current!.getBoundingClientRect();
    const put = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return [put(((e.clientX - r.left) / r.width) * DRAW_WIDTH, DRAW_WIDTH), put(((e.clientY - r.top) / r.height) * DRAW_HEIGHT, DRAW_HEIGHT)];
  };
  const add = (d: Draft) => {
    const stroke = {...d, points: thin(d.points)};
    if (send({type: 'draw_add', stroke})) setPending(stroke);
  };
  const down = (e: PointerEvent) => {
    if (!canSend || e.button) return;
    const p = at(e);
    if (tool === 'text') {
      if (words.trim()) (add({tool, color, points: p, text: words.trim()}), setWords(''));
      else setNote('Write the words first, then click where they go.');
      return;
    }
    setNote(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft({tool, color, points: [...p, ...p]});
  };
  const move = (e: PointerEvent) => {
    if (!draft) return;
    const p = at(e);
    setDraft(tool === 'pen' ? {...draft, points: [...draft.points, ...p]} : {...draft, points: [...draft.points.slice(0, 2), ...p]});
  };
  const up = () => {
    if (!draft) return;
    const xs = draft.points.filter((_, i) => i % 2 === 0);
    const ys = draft.points.filter((_, i) => i % 2);
    // A stray click is not a drawing; with the pen it is a dot.
    if (tool === 'pen' || Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) > 6) add(draft);
    setDraft(null);
  };
  const show = async () => {
    const r = await window.crewsync.feedAi('mine', "Look at the crew's drawing board with the crewsync see_drawing tool. Say in a few lines what it shows and what you would build from it. Do not change any files yet.");
    if (r.ok) onAi('Your AI is looking at the drawing');
    else setNote(r.error ?? 'Your AI could not be reached');
  };
  return (
    <VStack gap={3} padding={4}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <SegmentedControl label="Tool" value={tool} onChange={v => setTool(v as Tool)} size="sm">
          <SegmentedControlItem value="pen" label="Pen" />
          <SegmentedControlItem value="line" label="Line" />
          <SegmentedControlItem value="box" label="Box" />
          <SegmentedControlItem value="text" label="Words" />
        </SegmentedControl>
        <Selector label="Colour" isLabelHidden size="sm" value={color} onChange={v => setColor((v as DrawColor) ?? 'ink')} options={DRAW_COLORS.map(c => ({value: c, label: NAMES[c]}))} />
        {tool === 'text' && (
          <StackItem size="fill" style={{minWidth: 180}}>
            <TextInput label="Words to place" isLabelHidden size="sm" placeholder="Write, then click where it goes" value={words} onChange={v => setWords(v.slice(0, 200))} />
          </StackItem>
        )}
        {tool !== 'text' && <StackItem size="fill" />}
        <Button label="Undo mine" size="sm" isDisabled={!canSend || !strokes.some(s => s.by === myId)} onClick={() => send({type: 'draw_undo'})} />
        {isClearing ? (
          <>
            <Button label="Clear it for everyone" size="sm" variant="destructive" onClick={() => (send({type: 'draw_clear'}), setIsClearing(false))} />
            <Button label="Keep it" size="sm" variant="ghost" onClick={() => setIsClearing(false)} />
          </>
        ) : (
          <Button label="Clear" size="sm" isDisabled={!canSend || !strokes.length} onClick={() => setIsClearing(true)} />
        )}
        <Button label="Show it to my AI" size="sm" variant="primary" isDisabled={!strokes.length} onClick={() => void show()} />
      </HStack>
      {note && <Text type="supporting" color="secondary">{note}</Text>}
      <svg ref={sheet} viewBox={`0 0 ${DRAW_WIDTH} ${DRAW_HEIGHT}`} style={SHEET} role="img" aria-label={`Drawing board with ${strokes.length} parts`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)}>
        {strokes.map(s => <Shape key={s.id} s={s} />)}
        {pending && <Shape s={pending} />}
        {draft && <Shape s={draft} />}
      </svg>
      <Text type="supporting" color="secondary">Everyone in the room sees this and can draw on it.</Text>
    </VStack>
  );
}
