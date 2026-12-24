// The warm look with amber as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {warmTheme} from './warmTheme';

export const warmAmber = defineTheme({
  name: 'warm-amber',
  extends: warmTheme,
  tokens: {
    '--color-accent': ['#8F5400', '#E8B260'],
    '--color-accent-muted': ['#FAEEDC', '#44341B'],
    '--color-on-accent': ['#FFFFFF', '#241704'],
  },
});
