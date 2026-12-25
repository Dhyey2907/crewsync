// The app's look: light or dark, and the accent colour. Per person, on this laptop.
import {Switch} from '@astryxdesign/core/Switch';
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {Theme} from '@astryxdesign/core/theme';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Selector} from '@astryxdesign/core/Selector';
import '@astryxdesign/theme-neutral/fonts.css';
import {crewAmberTheme, crewBlueTheme, crewGreenTheme, crewRoseTheme, crewTheme} from './themes/crew/look-family';
import './themes/crew/look-family.css';
import {warmAmberTheme, warmBlueTheme, warmGreenTheme, warmRoseTheme, warmTheme} from './themes/warm/warm-family';
import './themes/warm/warm-family.css';
import {setRules} from '../electron/colour-sets';
import type {Accent, ColourSet, LaptopSettings} from '../electron/laptop-settings';
import {useLowPower} from './lowPower';
import {lookChanged} from './termLook';

const THEMES: Record<Accent, typeof crewTheme> = {violet: crewTheme, blue: crewBlueTheme, green: crewGreenTheme, rose: crewRoseTheme, amber: crewAmberTheme};
const WARM: Record<Accent, typeof warmTheme> = {violet: warmTheme, blue: warmBlueTheme, green: warmGreenTheme, rose: warmRoseTheme, amber: warmAmberTheme};

const colourSheet = new CSSStyleSheet();
let shown: LaptopSettings['layout'] = 'new';
/** The layout this window opened with. It stays until the window opens again: moving the terminal would end the AI in it. */
export const shownLayout = () => shown;

/** This laptop's choices, kept in step with every open CrewSync window. */
export function useLaptopSettings(): [LaptopSettings | null, (change: Partial<LaptopSettings>) => void] {
  const [s, setS] = useState<LaptopSettings | null>(null);
  useEffect(() => {
    void window.crewsync.laptop.get().then(setS);
    return window.crewsync.laptop.onChanged(setS);
  }, []);
  const change = useCallback((c: Partial<LaptopSettings>) => void window.crewsync.laptop.set(c).then(setS), []);
  return [s, change];
}

export function CrewLook({children}: {children: ReactNode}) {
  const [s] = useLaptopSettings();
  const opened = useRef(false);
  useLowPower();
  useLayoutEffect(() => {
    colourSheet.replaceSync(setRules(s?.theme ?? 'paper'));
    if (!document.adoptedStyleSheets.includes(colourSheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, colourSheet];
  }, [s?.theme]);
  useEffect(() => void lookChanged(), [s?.accent, s?.theme]);
  if (!s) return null; // a few milliseconds, so the wrong accent never flashes
  if (!opened.current) {
    opened.current = true;
    shown = s.layout;
  }
  return <Theme theme={(shown === 'new' ? WARM : THEMES)[s.accent] as typeof crewTheme}>{children}</Theme>;
}

const SET_NAMES: Record<ColourSet, string> = {paper: 'Paper, the usual one', slate: 'Slate, cool grey', forest: 'Forest, soft green', sand: 'Sand, warm and yellowish'};
const SIZES = [90, 100, 110, 125, 140];
const ACCENT_NAMES: Record<Accent, string> = {violet: 'Violet', blue: 'Blue', green: 'Green', rose: 'Rose', amber: 'Amber'};

/** How the window is arranged in the new layout. */
export function LayoutSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={3}>
      <Switch label="Short list at the left" description="Less used pages go under More, and tools that belong together share one row." value={s.shortSidebar} onChange={v => change({shortSidebar: v})} />
      <Switch label="Two pages side by side" description="A button next to the page name puts another page at the right." value={s.sideBySide} onChange={v => change({sideBySide: v})} />
    </VStack>
  );
}

export function LookSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        How CrewSync looks
      </Text>
      <Selector
        label="Light or dark"
        description="Only on this laptop. Your crew keep their own."
        value={s.mode}
        onChange={v => v && change({mode: v as LaptopSettings['mode']})}
        options={[
          {value: 'dark', label: 'Dark'},
          {value: 'light', label: 'Light'},
          {value: 'system', label: 'Same as Windows'},
        ]}
      />
      <Selector label="Colour set" description="The colours of the pages. Each has a light and a dark side." value={s.theme} onChange={v => v && change({theme: v as ColourSet})} options={(Object.keys(SET_NAMES) as ColourSet[]).map(v => ({value: v, label: SET_NAMES[v]}))} />
      <Selector label="Text size" description="Everything in CrewSync grows or shrinks along. Your app in the browser tab stays as it is." value={String(s.textSize)} onChange={v => v && change({textSize: Number(v)})} options={SIZES.map(n => ({value: String(n), label: `${n}%`}))} />
      <Selector
        label="Accent colour"
        value={s.accent}
        onChange={v => v && change({accent: v as Accent})}
        options={(Object.keys(ACCENT_NAMES) as Accent[]).map(a => ({value: a, label: ACCENT_NAMES[a]}))}
      />
      <Selector
        label="Low power mode"
        description="Fewer animations and slower background checks, so the battery lasts longer."
        value={s.lowPower}
        onChange={v => v && change({lowPower: v as LaptopSettings['lowPower']})}
        options={[
          {value: 'off', label: 'Off'},
          {value: 'battery', label: 'When on battery'},
          {value: 'on', label: 'Always'},
        ]}
      />
      <Selector
        label="Layout"
        description={s.layout === shown ? 'Your AI in the middle, or the layout from before 0.5.' : 'Changes when you close CrewSync and open it again, so the AI in your terminal keeps running.'}
        value={s.layout}
        onChange={v => v && change({layout: v as LaptopSettings['layout']})}
        options={[
          {value: 'new', label: 'New'},
          {value: 'classic', label: 'Classic'},
        ]}
      />
    </VStack>
  );
}
