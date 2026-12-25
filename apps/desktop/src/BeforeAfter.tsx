// How the running app looked before your AI started, next to how it looks now. The pictures stay in this window.
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Slider} from '@astryxdesign/core/Slider';
import {Heading, Text} from '@astryxdesign/core/Text';
import type {BrowserState} from '../electron/browser';
import {useLaptopSettings} from './Look';

type Shot = {src: string; at: number; isByHand: boolean};
const KEEP = 12;
const before = new Map<string, Shot>(); // by address; the last few pages
const remember = (url: string, shot: Shot) => {
  before.delete(url);
  before.set(url, shot);
  while (before.size > KEEP) before.delete(before.keys().next().value!);
};
const timeOf = (at: number) => new Date(at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

const css: Record<string, CSSProperties> = {
  box: {position: 'relative', overflow: 'hidden', width: 'fit-content', marginInline: 'auto', cursor: 'ew-resize', touchAction: 'none', userSelect: 'none', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)'},
  now: {display: 'block', maxWidth: '100%', maxHeight: '55vh'},
  then: {position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top left'},
  line: {position: 'absolute', top: 0, bottom: 0, width: 2, background: 'var(--color-accent)', pointerEvents: 'none'},
};

export function useBeforeAfter({view, ai, say}: {view: BrowserState | null; ai: string | undefined; say: (t: string | null) => void}) {
  const [settings] = useLaptopSettings();
  const isOn = !!settings?.beforeAfter;
  const [pair, setPair] = useState<{then: Shot; now: string} | null>(null);
  const [at, setAt] = useState(50);
  const [, redraw] = useState(0);
  const url = view?.url && !view.error && !view.sharedFrom && !view.devices ? view.url : null;

  // Your AI begins with something: this is the "before".
  const was = useRef(ai);
  useEffect(() => {
    const begins = (ai === 'thinking' || ai === 'working') && was.current !== 'thinking' && was.current !== 'working' && was.current !== 'waiting';
    was.current = ai;
    if (!isOn || !begins || !url) return;
    void window.crewsync.pictures.take('app').then(src => src && (remember(url, {src, at: Date.now(), isByHand: false}), redraw(n => n + 1)));
  }, [ai, url, isOn]);

  // The menu lies over the page: the picture can be taken once it is gone.
  const take = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 250));
      const src = await window.crewsync.pictures.take('app');
      if (src) return src;
    }
    say('The page could not be pictured. Try again in a moment.');
    return null;
  };
  const keep = async () => {
    const src = await take();
    if (!src || !url) return;
    remember(url, {src, at: Date.now(), isByHand: true});
    redraw(n => n + 1);
    say('Remembered how this page looks now.');
    setTimeout(() => say(null), 5000);
  };
  const compare = async () => {
    const then = url && before.get(url);
    const now = then && (await take());
    if (then && now) (setAt(50), setPair({then, now}));
  };
  const items = isOn
    ? [
        {label: 'Remember how it looks now', isDisabled: !url, onClick: () => void keep()},
        {label: 'Before and after', isDisabled: !url || !before.has(url), onClick: () => void compare()},
      ]
    : [];
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.buttons) return;
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))));
  };
  const dialog = (
    <Dialog isOpen={!!pair} onOpenChange={o => !o && setPair(null)} width={1100} padding={5}>
      {pair && (
        <VStack gap={3}>
          <HStack vAlign="center" gap={2}>
            <StackItem size="fill">
              <Heading level={3}>Before and after</Heading>
            </StackItem>
            <Button label="Close" size="sm" variant="ghost" onClick={() => setPair(null)} />
          </HStack>
          <Text color="secondary">{`Left: ${pair.then.isByHand ? 'as you remembered it' : 'before your AI started'} at ${timeOf(pair.then.at)}. Right: now. Drag over the picture.`}</Text>
          <div style={css.box} onPointerDown={drag} onPointerMove={drag}>
            <img src={pair.now} alt="The page now" style={css.now} draggable={false} />
            <img src={pair.then.src} alt="The page before" style={{...css.then, clipPath: `inset(0 ${100 - at}% 0 0)`}} draggable={false} />
            <div style={{...css.line, left: `${at}%`}} />
          </div>
          <Slider label="How much of before" isLabelHidden value={at} onChange={(v: number) => setAt(v)} valueDisplay="none" />
        </VStack>
      )}
    </Dialog>
  );
  return {items, dialog};
}
