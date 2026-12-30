// The two heads of the logo, as two friends: Ana's is white, Ben's is blue. A head is up while that person is in
// the room and ducks when they leave. What each of them has claimed hangs on the line between them.
import type {CSSProperties, ReactNode} from 'react';

export type Who = 'ana' | 'ben';
export type Tag = {file: string; who: Who};
const NAMES = {ana: 'Ana', ben: 'Ben'};

function Head({who, isUp = true, name}: {who: Who; isUp?: boolean; name?: boolean}) {
  const ana = who === 'ana';
  return (
    <svg className={`head head-${who}`} data-on={isUp || undefined} viewBox="0 0 120 140" aria-hidden="true">
      <g className="head-in">
        <path className="skin-line" d="M60 34V14" fill="none" strokeWidth="11" strokeLinecap="round" />
        <circle className="skin" cx="60" cy="13" r="11" />
        <rect className="skin" x="3" y="32" width="114" height="108" rx="28" />
        <path className="face awake" d={ana ? 'M46 56l25 21-25 21' : 'M44 78h32'} />
        <path className="face asleep" d="M44 66q16 11 32 0" />
        {name && <text className="head-name" x="60" y="121" textAnchor="middle">{NAMES[who]}</text>}
      </g>
    </svg>
  );
}

/** Both heads looking over the edge of whatever is below them. */
export const Peek = () => <div className="peek" aria-hidden="true"><Head who="ana" /><Head who="ben" /></div>;

const SAG = 26;
export function Line({ana, ben, tags}: {ana: boolean; ben: boolean; tags: Tag[]}) {
  const place = (who: Who, n: number) => (who === 'ana' ? 0.14 + n * 0.2 : 0.86 - n * 0.2);
  const count = {ana: 0, ben: 0};
  return (
    <div className="line">
      <div className="string" role="img" aria-label={tags.length ? `Claimed now: ${tags.map(t => `${t.file} by ${NAMES[t.who]}`).join(', ')}` : 'Nothing is claimed'}>
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={`M0 1Q50 ${SAG * 2 + 1} 100 1`} fill="none" strokeWidth="1.500" vectorEffect="non-scaling-stroke" /></svg>
        {tags.map(t => { const at = place(t.who, count[t.who]++); return <span key={t.who + t.file} className={`tag tag-${t.who}`} style={{left: `${at * 100}%`, top: `${1 + 4 * SAG * at * (1 - at)}px`} as CSSProperties}><b>{t.file}</b><i>{NAMES[t.who]}</i></span>; })}
      </div>
      <Head who="ana" isUp={ana} name /><Head who="ben" isUp={ben} name />
    </div>
  );
}

export const Stage = ({className = '', children}: {className?: string; children: ReactNode}) => <div className={`stage ${className}`}>{children}</div>;
