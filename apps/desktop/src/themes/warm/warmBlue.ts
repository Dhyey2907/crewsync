// The warm look with blue as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {warmTheme} from './warmTheme';

export const warmBlue = defineTheme({
  name: 'warm-blue',
  extends: warmTheme,
  tokens: {
    '--color-accent': ['#1B66B5', '#7DB8F6'],
    '--color-accent-muted': ['#E6F0FB', '#22374D'],
    '--color-on-accent': ['#FFFFFF', '#0A1420'],
  },
});
