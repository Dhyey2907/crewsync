import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/fonts.css';
import './theme/site.css';
import './site.css';
import {createRoot, hydrateRoot} from 'react-dom/client';
import {App} from './App';
import {LOAD} from './load';
import {PAGES, type PageId} from './data/site';

const named = document.documentElement.dataset.page as PageId | undefined;
const file = location.pathname.split('/').pop() || 'index.html';
const id = named ?? (Object.keys(PAGES) as PageId[]).find(k => PAGES[k].file === file) ?? 'home';
const root = document.getElementById('root')!;
const {default: Page} = await LOAD[id]();
if (root.firstElementChild) hydrateRoot(root, <App id={id} Page={Page} />); else createRoot(root).render(<App id={id} Page={Page} />);
