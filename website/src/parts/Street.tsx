// Two flats across a street in the evening: Ana's window on the left, Ben's on the right. A light is on while
// that person is in the room, and what each of them has claimed hangs on the line between them.
import type {CSSProperties, ReactNode} from 'react';

export type Tag = {file: string; who: 'ana' | 'ben'};
const WALL = {ana: '#121A2A', ben: '#182236'}, GLASS = '#0C121E', FRAME = '#33415C', SILL = '#3D4C6A';

function Pane({x, y, w = 64, h = 88, kind = 0}: {x: number; y: number; w?: number; h?: number; kind?: number}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={GLASS} stroke={FRAME} strokeWidth="3" />
      {kind === 1 && <path d={`M${x + 2} ${y + 2}h${w / 2 - 6}v${h - 4}h-${w / 2 - 6}z`} fill="#1F2B42" />}
      {kind === 2 && <path d={`M${x + 2} ${y + 2}h${w - 4}v${h * 0.4}h-${w - 4}z`} fill="#1F2B42" />}
      <path d={`M${x + w / 2} ${y}v${h}`} stroke={FRAME} strokeWidth="2.500" />
      <rect x={x - 5} y={y + h} width={w + 10} height="6" fill={SILL} />
      {kind === 3 && <g fill="#2C4A46"><path d={`M${x + 10} ${y + h}c-7-16 5-24 9-13 1-13 12-11 10 1 7-7 12 2 5 12z`} /><rect x={x + 9} y={y + h - 9} width="26" height="9" fill="#5A4038" /></g>}
    </g>
  );
}

/** The window that matters: someone at a desk, with a lamp that is on or off. */
function Room({who, isOn}: {who: 'ana' | 'ben'; isOn: boolean}) {
  const ana = who === 'ana', x = 104, y = 150, w = 156, h = 118, ink = '#4A2C12';
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={GLASS} />
      <g className="lit" data-on={isOn || undefined}>
        <rect x={x} y={y} width={w} height={h} fill="#F4BE62" />
        <rect x={x} y={y + 84} width={w} height="34" fill="#D9973C" />
        {/* a shelf, or a picture */}
        {ana ? <g fill="#C27F2C"><rect x={x + 12} y={y + 34} width="44" height="4" /><rect x={x + 16} y={y + 16} width="6" height="18" /><rect x={x + 24} y={y + 12} width="7" height="22" /><rect x={x + 33} y={y + 18} width="6" height="16" /></g>
          : <g fill="#C27F2C"><rect x={x + 108} y={y + 16} width="34" height="26" /><rect x={x + 112} y={y + 20} width="26" height="18" fill="#E8AC4E" /></g>}
        {/* the lamp */}
        <path d={`M${x + (ana ? 122 : 34)} ${y}v20`} stroke={ink} strokeWidth="2" />
        <path d={`M${x + (ana ? 108 : 20)} ${y + 34}l7-14h14l7 14z`} fill={ink} />
        <path d={`M${x + (ana ? 114 : 26)} ${y + 34}h16v3h-16z`} fill="#FFF0C9" />
        {/* the person */}
        {ana ? <g fill={ink}><path d={`M${x + 34} ${y + 118}c0-34 12-46 28-46s26 14 27 46z`} /><circle cx={x + 63} cy={y + 56} r="15" /><path d={`M${x + 47} ${y + 56}c-1-22 30-24 32-3 3 12 0 22-4 24l-6-20-16-4-4 22c-3-4-3-12-2-19z`} /></g>
          : <g fill={ink}><path d={`M${x + 66} ${y + 118}c0-32 12-44 29-44s29 12 29 44z`} /><circle cx={x + 94} cy={y + 57} r="15" /><path d={`M${x + 78} ${y + 55}c0-22 33-22 33 0l-5-6h-22z`} /></g>}
        {/* the desk and the laptop */}
        <rect x={x} y={y + 106} width={w} height="12" fill="#7A4A1C" />
        {ana ? <path d={`M${x + 90} ${y + 106}l8-26h38l-7 26z`} fill="#2A1A0E" /> : <path d={`M${x + 66} ${y + 106}l-8-26h-38l7 26z`} fill="#2A1A0E" />}
      </g>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke={FRAME} strokeWidth="4" />
      <path d={`M${x + w / 2} ${y}v${h}`} stroke={FRAME} strokeWidth="3" />
      <rect x={x - 7} y={y + h} width={w + 14} height="8" fill={SILL} />
    </g>
  );
}

function House({who, isOn}: {who: 'ana' | 'ben'; isOn: boolean}) {
  const wall = WALL[who], rows = Array.from({length: 12}, (_, i) => i);
  const art = (
    <>
      {who === 'ana'
        ? <><rect x="0" y="34" width="300" height="1700" fill={wall} /><rect x="0" y="26" width="306" height="12" fill="#26334C" /><path d="M54 26V4h26v22zM196 26v-14h40v14z" fill={wall} /><path d="M216 12V-16M204-10h24M208-3h16" stroke="#26334C" strokeWidth="2.500" /></>
        : <><path d="M0 60L110 14l190 0v1720H0z" fill={wall} /><path d="M-6 66L108 16h200" stroke="#2C3A56" strokeWidth="9" fill="none" /><path d="M190 14V-12h30V14z" fill={wall} /></>}
      <path d={who === 'ana' ? 'M286 38V1700' : 'M14 58V1700'} stroke="#26334C" strokeWidth="6" />
      <Pane x={24} y={164} h={88} kind={who === 'ana' ? 3 : 2} />
      <Room who={who} isOn={isOn} />
      {rows.map(r => [24, 112, 200].map((x, i) => <Pane key={`${r}-${x}`} x={x} y={330 + r * 136} kind={(r * 5 + i * 3 + (who === 'ana' ? 1 : 0)) % 4} />))}
    </>
  );
  return <svg className={`house house-${who}`} viewBox="0 -20 300 1500" preserveAspectRatio="xMidYMin slice" aria-hidden="true">{art}</svg>;
}

/** Far roofs, along the bottom of a strip of sky. */
export const Roofs = () => (
  <svg className="roofs" viewBox="0 0 1600 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path fill="#2F3C58" d="M0 90V52h70V34h60v18h50l40-26 40 26h60V20h90v36h70V40h50v16h80l46-30 46 30h40V26h84v34h60V44h70v16h50l36-24 36 24h64V30h80v30h64V48h90v12h30l40-28 40 28h54V60h60v30z" />
    <path fill="#1B2539" d="M0 90V70h110V54h70v16h90l34-22 34 22h110V58h90v14h120V52h60v20h140l30-20 30 20h90V60h120v12h100V56h70v16h120l32-20 32 20h88v18z" />
  </svg>
);

const SAG = 26;
export function Line({tags}: {tags: Tag[]}) {
  const place = (who: Tag['who'], n: number) => (who === 'ana' ? 0.09 + n * 0.17 : 0.91 - n * 0.17);
  const count = {ana: 0, ben: 0};
  return (
    <div className="line" role="img" aria-label={tags.length ? `Claimed now: ${tags.map(t => `${t.file} by ${t.who === 'ana' ? 'Ana' : 'Ben'}`).join(', ')}` : 'Nothing is claimed'}>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={`M0 1Q50 ${SAG * 2 + 1} 100 1`} fill="none" stroke="#8491AB" strokeWidth="1.500" vectorEffect="non-scaling-stroke" /></svg>
      {tags.map(t => { const at = place(t.who, count[t.who]++); return <span key={t.who + t.file} className="tag" style={{left: `${at * 100}%`, top: `${1 + 4 * SAG * at * (1 - at)}px`} as CSSProperties}><b>{t.file}</b>{t.who === 'ana' ? 'Ana' : 'Ben'}</span>; })}
    </div>
  );
}

export function Street({ana, ben, className = '', children}: {ana: boolean; ben: boolean; className?: string; children: ReactNode}) {
  return (
    <div className={`street ${className}`}>
      <div className="sky" aria-hidden="true"><i /><i /><i /><i /></div>
      <House who="ana" isOn={ana} /><House who="ben" isOn={ben} />
      {children}
    </div>
  );
}
