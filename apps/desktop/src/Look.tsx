// The app's look: light or dark, and the accent colour. Per person, on this laptop.
import {useCallback, useEffect, useState, type ReactNode} from 'react';
import {Theme} from '@astryxdesign/core/theme';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Selector} from '@astryxdesign/core/Selector';
import '@astryxdesign/theme-neutral/fonts.css';
import {crewAmberTheme, crewBlueTheme, crewGreenTheme, crewRoseTheme, crewTheme} from './themes/crew/look-family';
import './themes/crew/look-family.css';
import type {Accent, LaptopSettings} from '../electron/laptop-settings';
import {lookChanged} from './termLook';

const THEMES: Record<Accent, typeof crewTheme> = {violet: crewTheme, blue: crewBlueTheme, green: crewGreenTheme, rose: crewRoseTheme, amber: crewAmberTheme};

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
  useEffect(() => void lookChanged(), [s?.accent]);
  if (!s) return null; // a few milliseconds, so the wrong accent never flashes
  return <Theme theme={THEMES[s.accent]}>{children}</Theme>;
}

const ACCENT_NAMES: Record<Accent, string> = {violet: 'Violet', blue: 'Blue', green: 'Green', rose: 'Rose', amber: 'Amber'};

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
      <Selector
        label="Accent colour"
        value={s.accent}
        onChange={v => v && change({accent: v as Accent})}
        options={(Object.keys(ACCENT_NAMES) as Accent[]).map(a => ({value: a, label: ACCENT_NAMES[a]}))}
      />
    </VStack>
  );
}
