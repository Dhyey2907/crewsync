// The site's own look, in the logo's colours: ink, white and blue.
import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';

export const siteTheme = defineTheme({
  name: 'site',
  extends: neutralTheme,
  radius: {base: 4, multiplier: 1},
  tokens: {
    '--color-background-body': ['#F6F7F9', '#121419'],
    '--color-background-muted': ['#E9EBF0', '#23272F'],
    '--color-background-card': ['#FFFFFF', '#1C1F26'],
    '--color-background-surface': ['#FFFFFF', '#1C1F26'],
    '--color-background-popover': ['#FFFFFF', '#23272F'],
    '--color-text-primary': ['#1C1F26', '#F1F3F7'],
    '--color-text-secondary': ['#535965', '#A9AFBC'],
    '--color-border': ['#1C1F261A', '#F1F3F71A'],
    '--color-border-emphasized': ['#C5C9D2', '#434957'],
    '--color-border-control': ['#7C8391', '#7C8391'],
    '--color-accent': ['#1F5FD6', '#4C8DFF'],
    '--color-accent-muted': ['#E3ECFF', '#1D2C4A'],
    '--color-on-accent': ['#FFFFFF', '#0D1424'],
    '--focus-outline-color': 'var(--color-text-primary)',
  },
});
