// The warm look with green as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {warmTheme} from './warmTheme';

export const warmGreen = defineTheme({
  name: 'warm-green',
  extends: warmTheme,
  tokens: {
    '--color-accent': ['#25704A', '#7CCB9D'],
    '--color-accent-muted': ['#E4F3EA', '#243C2F'],
    '--color-on-accent': ['#FFFFFF', '#0B1A12'],
  },
});
