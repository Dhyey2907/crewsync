import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import {CrewLook} from './Look';
import {CaptureWindow} from './Capture';
import {MiniCrew} from './Mini';
import Workspace from './Workspace';

// A file dropped where nothing takes it would replace the whole app with that file.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, e => e.dataTransfer?.types.includes('Files') && e.preventDefault());

// Kept in memory only, for the problem report someone may choose to write.
window.addEventListener('error', e => window.crewsync?.care.problem(e.error instanceof Error ? (e.error.stack ?? e.message) : e.message));
window.addEventListener('unhandledrejection', e => window.crewsync?.care.problem(e.reason instanceof Error ? (e.reason.stack ?? e.reason.message) : String(e.reason)));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrewLook>
      {location.hash === '#capture' ? <CaptureWindow /> : location.hash === '#mini' ? <MiniCrew /> : <Workspace />}
    </CrewLook>
  </StrictMode>,
);
