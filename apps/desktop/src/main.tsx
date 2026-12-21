import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {Theme} from '@astryxdesign/core/theme';
import {themes} from './astryx-themes';
import Workspace from './Workspace';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes.crew}>
      <Workspace />
    </Theme>
  </StrictMode>,
);
