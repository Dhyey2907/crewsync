// The warm look with rose as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {warmTheme} from './warmTheme';

export const warmRose = defineTheme({
  name: 'warm-rose',
  extends: warmTheme,
  tokens: {
    '--color-accent': ['#B0365F', '#F29ABA'],
    '--color-accent-muted': ['#FBE8EF', '#4A2A37'],
    '--color-on-accent': ['#FFFFFF', '#260C17'],
  },
});
