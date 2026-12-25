// Explore, Map, Big picture: folders as boxes with arrows between them. It reads the project again by itself.
import {useMemo, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import type {MapFile} from '../electron/explore';
import {asMermaid, bigPicture} from './folderPicture';

const W = 168;
const H = 56;
const GAP = 28;
const DOWN = 64;

export default function BigPicture({files, left, onFolder}: {files: MapFile[]; left: number; onFolder: (folder: string) => void}) {
  const picture = useMemo(() => bigPicture(files), [files]);
  const [picked, setPicked] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const at = new Map(picture.boxes.map(b => [b.id, {x: b.col * (W + GAP), y: b.row * (H + DOWN)}]));
  const width = Math.max(W, picture.cols * (W + GAP) - GAP);
  const height = Math.max(H, picture.rows * (H + DOWN) - DOWN);
  const box = picture.boxes.find(b => b.id === picked);
  const uses = picture.arrows.filter(a => a.from === box?.id).map(a => a.to);
  const usedBy = picture.arrows.filter(a => a.to === box?.id).map(a => a.from);
  return (
    <VStack gap={4} data-big-picture>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <StackItem size="fill" style={{minWidth: 200}}>
          <Text type="supporting" color="secondary">
            {`Each box is a folder. An arrow goes from a folder to one it uses.${left ? ` ${left} files did not fit in.` : ''}`}
          </Text>
        </StackItem>
        <Button label={isCopied ? 'Copied' : 'Copy as Mermaid'} size="sm" tooltip="Text that GitHub draws as this picture" onClick={() => void navigator.clipboard.writeText(asMermaid(picture)).then(() => setIsCopied(true))} />
      </HStack>
      {box && (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{box.id}</Text>
            <Button label="Show its files" size="sm" onClick={() => onFolder(box.id)} />
          </HStack>
          <Text type="supporting" color="secondary">{`Uses: ${uses.join(', ') || 'no other folder'}`}</Text>
          <Text type="supporting" color="secondary">{`Used by: ${usedBy.join(', ') || 'no other folder'}`}</Text>
        </VStack>
      )}
      <div style={{overflowX: 'auto', padding: 'var(--spacing-1)'}}>
        <svg width={width + 4} height={height + 4} viewBox={`-2 -2 ${width + 4} ${height + 4}`} role="group" aria-label="The folders of this project and what they use">
          <defs>
            {['on', 'off'].map(k => (
              <marker key={k} id={`arrow-${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0L8 4L0 8z" fill={k === 'on' ? 'var(--color-accent)' : 'var(--color-text-secondary)'} />
              </marker>
            ))}
          </defs>
          {picture.arrows.map(a => {
            const f = at.get(a.from)!;
            const t = at.get(a.to)!;
            const isOn = picked === a.from || picked === a.to;
            const isDown = t.y > f.y;
            const isLevel = t.y === f.y;
            // Side by side: under the boxes. Upwards, in a circle: from the top to the bottom.
            const [x1, y1, x2, y2] = isLevel ? [f.x + W / 2, f.y + H, t.x + W / 2, t.y + H] : isDown ? [f.x + W / 2, f.y + H, t.x + W / 2, t.y] : [f.x + W / 2 + 24, f.y, t.x + W / 2 + 24, t.y + H];
            const bend = isLevel ? DOWN * 0.6 : isDown ? DOWN * 0.6 : -DOWN * 0.6;
            return <path key={`${a.from}>${a.to}`} d={`M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${isLevel ? y2 + bend : y2 - bend} ${x2} ${y2}`} fill="none" stroke={isOn ? 'var(--color-accent)' : 'var(--color-text-secondary)'} strokeOpacity={isOn || !picked ? 0.9 : 0.25} strokeWidth={Math.min(3, 1 + a.count / 8)} markerEnd={`url(#arrow-${isOn ? 'on' : 'off'})`} />;
          })}
          {picture.boxes.map(b => {
            const p = at.get(b.id)!;
            const pick = () => setPicked(b.id === picked ? null : b.id);
            const short = b.id.length > 21 ? `…${b.id.slice(-20)}` : b.id;
            return (
              <g key={b.id} transform={`translate(${p.x} ${p.y})`} role="button" tabIndex={0} aria-pressed={b.id === picked} aria-label={`${b.id}, ${b.files === 1 ? '1 file' : `${b.files} files`}`} data-folder={b.id} style={{cursor: 'pointer'}} onClick={pick} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick())}>
                <title>{b.id}</title>
                <rect width={W} height={H} rx={8} fill="var(--color-background-card)" stroke={b.id === picked ? 'var(--color-accent)' : 'var(--color-border)'} strokeWidth={b.id === picked ? 2 : 1} />
                <text x={12} y={24} fontSize={13} fontWeight={600} fill="var(--color-text-primary)">{short}</text>
                <text x={12} y={42} fontSize={12} fill="var(--color-text-secondary)">{b.files === 1 ? '1 file' : `${b.files} files`}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </VStack>
  );
}
