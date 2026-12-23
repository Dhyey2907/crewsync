import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {CrewLook} from './Look';
import {MiniCrew} from './Mini';
import Workspace from './Workspace';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrewLook>
      {location.hash === '#mini' ? <MiniCrew /> : <Workspace />}
    </CrewLook>
  </StrictMode>,
);
