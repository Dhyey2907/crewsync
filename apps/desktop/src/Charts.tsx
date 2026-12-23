// Small charts for the Progress tab, drawn as SVG (Astryx has no chart component). Colours come from the
// theme's data colours. Hover a day, or focus the chart and use the arrow keys, to read its numbers.
import {useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {dayLabel} from './trackingPrefs';

export const DATA_COLORS = {first: 'var(--color-data-categorical-cyan)', second: 'var(--color-data-categorical-brown)'};
export type Series = {name: string; color: string};
export type Day = {day: string; values: number[]};

const HEIGHT = 160;
const TOP = 10;
const BOTTOM = 20;
const LEFT = 44;

/** A round top for the axis whose half is round too, never below `least`. */
export function niceTop(max: number, least: number): number {
  if (max <= least) return least;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 6, 8, 10].map(m => m * p).find(t => t >= max - 1e-9)!;
}

function Swatch({color}: {color: string}) {
  return (
    <svg width="10" height="10" aria-hidden="true">
      <rect width="10" height="10" rx="2" fill={color} />
    </svg>
  );
}

/** A column with a rounded top and a square foot. */
const column = (x: number, y: number, w: number, h: number, round: boolean) => {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
};

/** Columns per day, stacked when there is more than one series. */
export function DayColumns({title, series, days, format, least = 4}: {title: string; series: Series[]; days: Day[]; format: (n: number) => string; least?: number}) {
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(480);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!svg.current) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.max(220, e.contentRect.width)));
    o.observe(svg.current);
    return () => o.disconnect();
  }, []);
  const sum = (d: Day) => d.values.reduce((a, b) => a + b, 0);
  const top = niceTop(Math.max(0, ...days.map(sum)), least);
  const plot = HEIGHT - TOP - BOTTOM;
  const y = (n: number) => TOP + plot * (1 - n / top);
  const slot = (width - LEFT) / days.length;
  const bar = Math.max(2, Math.min(24, slot * 0.65));
  const every = Math.ceil(64 / slot); // room for one date label
  const picked = at === null ? null : days[Math.min(at, days.length - 1)];
  const total = days.reduce((n, d) => n + sum(d), 0);
  const parts = (values: number[]) => (series.length === 1 ? format(values[0]) : series.map((s, i) => `${s.name} ${format(values[i])}`).join(', '));
  const move = (n: number) => setAt(a => Math.max(0, Math.min(days.length - 1, (a ?? days.length) + n)));

  return (
    <VStack gap={2}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Text weight="semibold">{title}</Text>
        <Text type="supporting" color="secondary" aria-live="polite">
          {picked ? `${dayLabel(picked.day)}: ${parts(picked.values)}` : total ? `${format(total)} in all` : 'Nothing yet'}
        </Text>
      </HStack>
      <svg
        ref={svg}
        width="100%"
        height={HEIGHT}
        role="img"
        aria-label={`${title}, by day. ${format(total)} in all.`}
        tabIndex={0}
        onMouseMove={e => {
          const x = e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT;
          setAt(x < 0 ? null : Math.min(days.length - 1, Math.floor(x / slot)));
        }}
        onMouseLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={e => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          move(e.key === 'ArrowLeft' ? -1 : 1);
        }}
      >
        {[0, top / 2, top].map(t => (
          <g key={t}>
            <line x1={LEFT} x2={width} y1={y(t)} y2={y(t)} stroke="var(--color-border)" />
            <text x={LEFT - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fill="var(--color-text-secondary)" fontSize="11" style={{fontVariantNumeric: 'tabular-nums'}}>
              {format(t)}
            </text>
          </g>
        ))}
        {at !== null && <rect x={LEFT + Math.min(at, days.length - 1) * slot} y={TOP} width={slot} height={plot} fill="var(--color-border)" />}
        {days.map((d, i) => {
          let base = 0;
          const x = LEFT + i * slot + (slot - bar) / 2;
          const last = d.values.findLastIndex(v => v > 0);
          return (
            <g key={d.day}>
              {d.values.map((v, s) => {
                if (!v) return null;
                const from = y(base) - (base ? 2 : 0); // a gap between stacked parts
                base += v;
                return <path key={s} d={column(x, y(base), bar, Math.max(1, from - y(base)), s === last)} fill={series[s].color} />;
              })}
              {(days.length - 1 - i) % every === 0 && i * slot + slot / 2 > 20 && (
                <text x={Math.min(LEFT + i * slot + slot / 2, width - 20)} y={HEIGHT - 4} textAnchor="middle" fill="var(--color-text-secondary)" fontSize="11">
                  {dayLabel(d.day, false)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {series.length > 1 && (
        <HStack gap={4}>
          {series.map(s => (
            <HStack key={s.name} gap={1.5} vAlign="center">
              <Swatch color={s.color} />
              <Text type="supporting" color="secondary">
                {s.name}
              </Text>
            </HStack>
          ))}
        </HStack>
      )}
    </VStack>
  );
}
