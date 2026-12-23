// CrewSync's theme with green as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {crewTheme} from './crewTheme';

export const crewGreen = defineTheme({
  name: 'crew-green',
  extends: crewTheme,
  tokens: {
    '--color-accent': ['#25704A', '#6CC492'],
    '--color-accent-muted': ['#E4F3EA', '#183626'],
    '--color-on-accent': ['#FFFFFF', '#08160E'],
  },
});
