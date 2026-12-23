import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {CrewLook} from './Look';
import Workspace from './Workspace';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrewLook>
      <Workspace />
    </CrewLook>
  </StrictMode>,
);
