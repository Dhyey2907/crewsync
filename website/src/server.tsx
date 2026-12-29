import {renderToString} from 'react-dom/server';
import {App} from './App';
import {PAGES, type PageId} from './data/site';
import {LOAD} from './load';

export {PAGES};
export const render = async (id: PageId) => { const {default: Page} = await LOAD[id](); return renderToString(<App id={id} Page={Page} />); };
