// The site's own look: an evening street. One lamp colour, which always means that someone is there.
import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';

export const siteTheme = defineTheme({
  name: 'site',
  extends: neutralTheme,
  radius: {base: 4, multiplier: 1},
  tokens: {
    '--color-background-body': ['#F5F7F9', '#10151E'],
    '--color-background-muted': ['#E9EDF1', '#1D2533'],
    '--color-background-card': ['#FFFFFF', '#171E2A'],
    '--color-background-surface': ['#FFFFFF', '#171E2A'],
    '--color-background-popover': ['#FFFFFF', '#1D2533'],
    '--color-text-primary': ['#16202E', '#ECEFF4'],
    '--color-text-secondary': ['#4A5768', '#A5AEBD'],
    '--color-border': ['#16202E1A', '#ECEFF41A'],
    '--color-border-emphasized': ['#C3CBD5', '#3A465A'],
    '--color-border-control': ['#7A8696', '#7A8696'],
    '--color-accent': ['#16202E', '#F4BE62'],
    '--color-accent-muted': ['#E9EDF1', '#1D2533'],
    '--color-on-accent': ['#FFFFFF', '#2A1A0E'],
    '--focus-outline-color': 'var(--color-text-primary)',
  },
});
