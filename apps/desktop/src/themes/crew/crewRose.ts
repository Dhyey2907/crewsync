// CrewSync's theme with rose as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {crewTheme} from './crewTheme';

export const crewRose = defineTheme({
  name: 'crew-rose',
  extends: crewTheme,
  tokens: {
    '--color-accent': ['#B0365F', '#F28DB0'],
    '--color-accent-muted': ['#FBE8EF', '#43202E'],
    '--color-on-accent': ['#FFFFFF', '#1D0A12'],
  },
});
