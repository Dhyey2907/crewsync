// CrewSync's theme with blue as the accent. Rebuild with: npm run themes
import {defineTheme} from '@astryxdesign/core/theme';
import {crewTheme} from './crewTheme';

export const crewBlue = defineTheme({
  name: 'crew-blue',
  extends: crewTheme,
  tokens: {
    '--color-accent': ['#1B66B5', '#6FB1F5'],
    '--color-accent-muted': ['#E6F0FB', '#16304A'],
    '--color-on-accent': ['#FFFFFF', '#0A1420'],
  },
});
