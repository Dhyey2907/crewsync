// CrewSync's theme with amber as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {crewTheme} from './crewTheme';

export const crewAmber = defineTheme({
  name: 'crew-amber',
  extends: crewTheme,
  tokens: {
    '--color-accent': ['#8F5400', '#E8AE55'],
    '--color-accent-muted': ['#FAEEDC', '#3D2C10'],
    '--color-on-accent': ['#FFFFFF', '#1A1103'],
  },
});
