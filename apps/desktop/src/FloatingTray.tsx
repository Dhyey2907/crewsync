// The message box, either in its place under your AI or as a small tray that floats over every page. It stays one
// component in both, so a half-written message survives popping out and going back.
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {HStack, Stack, StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {ArrowDownOnSquareIcon, ArrowsPointingOutIcon, ChevronDownIcon, ChevronUpIcon} from '@heroicons/react/24/outline';

const KEY = 'crewsync:message-tray';
const WIDTH = 420;
const EDGE = 8;
const STEP = 24;

/** Where its bottom left corner is, so it grows upwards while you write. */
type Spot = {left: number; bottom: number};
type Saved = Spot & {isSmall?: boolean};

const docked: CSSProperties = {width: '100%', maxWidth: 780, marginInline: 'auto'};
const floating: CSSProperties = {
  position: 'fixed',
  zIndex: 20,
  width: WIDTH,
  maxWidth: `calc(100vw - ${EDGE * 2}px)`,
  background: 'var(--color-background-surface)',
  border: '1px solid var(--color-border-emphasized)',
  borderRadius: 'var(--radius-container)',
  boxShadow: 'var(--shadow-high)',
};
const handle: CSSProperties = {cursor: 'move', touchAction: 'none', userSelect: 'none'};

const read = (): Saved | null => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return s && Number.isFinite(s.left) && Number.isFinite(s.bottom) ? s : null;
  } catch {
    return null;
  }
};

export default function FloatingTray(props: {isFloating: boolean; onFloat: (on: boolean) => void; title: string; children: ReactNode}) {
  const {isFloating} = props;
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{x: number; y: number; from: Spot} | null>(null);
  const [saved] = useState(read);
  const [spot, setSpot] = useState<Spot>(() => saved ?? {left: (innerWidth - WIDTH) / 2, bottom: 24});
  const [isSmall, setIsSmall] = useState(saved?.isSmall ?? false);

  /** Always whole inside the window. */
  const inside = useCallback((s: Spot): Spot => {
    const w = el.current?.offsetWidth ?? WIDTH;
    const h = el.current?.offsetHeight ?? 0;
    return {left: Math.max(EDGE, Math.min(s.left, innerWidth - w - EDGE)), bottom: Math.max(EDGE, Math.min(s.bottom, innerHeight - h - EDGE))};
  }, []);

  /** The page in the browser panel can't be used while something lies over it, so the tray moves off it if there is room. */
  const settle = useCallback(
    (s: Spot): Spot => {
      const at = inside(s);
      const page = document.querySelector('[data-browser-page]')?.getBoundingClientRect();
      const w = el.current?.offsetWidth ?? WIDTH;
      const h = el.current?.offsetHeight ?? 0;
      const top = innerHeight - at.bottom - h;
      const isOver = page && page.width > 1 && at.left < page.right && at.left + w > page.left && top < page.bottom && top + h > page.top;
      return isOver && page.left - w - EDGE >= EDGE ? {...at, left: page.left - w - EDGE} : at;
    },
    [inside],
  );

  useLayoutEffect(() => {
    if (!isFloating) return;
    const again = () => {
      if (drag.current) return;
      setSpot(s => {
        const n = settle(s);
        return n.left === s.left && n.bottom === s.bottom ? s : n;
      });
    };
    again();
    const size = new ResizeObserver(again);
    if (el.current) size.observe(el.current);
    addEventListener('resize', again);
    const timer = setInterval(again, 500); // the browser panel can open or be made wider at any time
    return () => {
      size.disconnect();
      removeEventListener('resize', again);
      clearInterval(timer);
    };
  }, [isFloating, settle]);

  useEffect(() => {
    if (isFloating) localStorage.setItem(KEY, JSON.stringify({...spot, isSmall}));
  }, [isFloating, spot, isSmall]);

  const down = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    drag.current = {x: e.clientX, y: e.clientY, from: spot};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d) setSpot(inside({left: d.from.left + e.clientX - d.x, bottom: d.from.bottom - (e.clientY - d.y)}));
  };
  const drop = () => {
    if (!drag.current) return;
    drag.current = null;
    setSpot(settle);
  };
  const arrows = (e: KeyboardEvent<HTMLElement>) => {
    const by = {ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP]}[e.key];
    if (!by || e.target !== e.currentTarget) return;
    e.preventDefault();
    setSpot(s => settle({left: s.left + by[0]!, bottom: s.bottom + by[1]!}));
  };

  return (
    <Stack
      ref={el}
      direction="vertical"
      paddingInline={isFloating ? 2 : 4}
      paddingBlock={isFloating ? 2 : 3}
      gap={isFloating ? 2 : 0}
      style={isFloating ? {...floating, left: spot.left, bottom: spot.bottom} : docked}
      {...(isFloating ? {role: 'region', 'aria-label': 'Message tray', 'data-over-browser': ''} : {})}
    >
      {isFloating ? (
        <HStack
          key="bar"
          gap={1}
          vAlign="center"
          paddingInline={2}
          style={handle}
          role="group"
          tabIndex={0}
          aria-label="Move the message tray. Drag it, or use the arrow keys"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyDown={arrows}
        >
          <Text type="supporting" color="secondary" maxLines={1}>
            {props.title}
          </Text>
          <StackItem size="fill" />
          <Button
            label={isSmall ? 'Open the tray' : 'Fold the tray'}
            tooltip={isSmall ? 'Open the tray' : 'Fold the tray'}
            isIconOnly
            size="sm"
            variant="ghost"
            icon={<Icon icon={isSmall ? ChevronUpIcon : ChevronDownIcon} size="sm" />}
            onClick={() => setIsSmall(!isSmall)}
          />
          <Button label="Put it back" tooltip="Put it back under your AI" isIconOnly size="sm" variant="ghost" icon={<Icon icon={ArrowDownOnSquareIcon} size="sm" />} onClick={() => props.onFloat(false)} />
        </HStack>
      ) : null}
      <Stack key="box" direction="vertical" style={isFloating && isSmall ? {display: 'none'} : undefined}>
        {props.children}
      </Stack>
    </Stack>
  );
}

export function FloatButton({onClick}: {onClick: () => void}) {
  return <Button label="Float" tooltip="Float over every page" isIconOnly size="sm" variant="ghost" icon={<Icon icon={ArrowsPointingOutIcon} size="sm" />} onClick={onClick} />;
}
