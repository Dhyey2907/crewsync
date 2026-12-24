// The warm look of the new layout: soft paper greys, calm lines, CrewSync's own accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';

export const warmTheme = defineTheme({
  name: 'warm',
  extends: neutralTheme,
  radius: {base: 4, multiplier: 1},
  tokens: {
    '--color-background-body': ['#FBFAF7', '#262523'],
    '--color-background-muted': ['#F3F1EB', '#1F1E1C'],
    '--color-background-card': ['#FFFFFF', '#2E2D2A'],
    '--color-background-surface': ['#FFFFFF', '#2E2D2A'],
    '--color-background-popover': ['#FFFFFF', '#33322E'],
    '--color-background-gray': ['#E9E6DE', '#3A3835'],
    '--color-background-inverted': ['#2B2A27', '#F5F3EE'],
    '--color-text-primary': ['#2B2A27', '#EFEDE6'],
    '--color-text-secondary': ['#65625A', '#ABA79D'],
    '--color-border': ['#2B2A2717', '#F5F3EE1A'],
    '--color-border-emphasized': ['#D8D4C9', '#54514B'],
    '--color-border-control': ['#87837A', '#827E75'],
    '--color-accent': ['#5B5BD6', '#A3A1FA'],
    '--color-accent-muted': ['#ECEBFA', '#35334F'],
    '--color-on-accent': ['#FFFFFF', '#15142A'],
    '--focus-outline-color': 'var(--color-accent)',
  },
});
