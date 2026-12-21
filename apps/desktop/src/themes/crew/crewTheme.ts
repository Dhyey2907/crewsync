// CrewSync's theme: the neutral theme with a friendly violet accent and softer corners.
import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';

export const crewTheme = defineTheme({
  name: 'crew',
  extends: neutralTheme,
  radius: {base: 6, multiplier: 1.25},
  tokens: {
    '--color-accent': ['#5B5BD6', '#8E8CF7'],
    '--color-accent-muted': ['#EDEDFC', '#25244A'],
    '--color-on-accent': ['#FFFFFF', '#0F0F1A'],
    '--focus-outline-color': 'var(--color-accent)',
  },
});
