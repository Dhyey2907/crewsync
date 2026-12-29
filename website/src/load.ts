import type {ComponentType} from 'react';
import type {PageId} from './data/site';
/** Each page is a file of its own, so a visitor only downloads the one they open. */
export const LOAD: Record<PageId, () => Promise<{default: ComponentType}>> = {
  home: () => import('./pages/Home'), features: () => import('./pages/Features'), tour: () => import('./pages/Tour'), safety: () => import('./pages/Safety'),
  guide: () => import('./pages/Guide'), download: () => import('./pages/Download'), changelog: () => import('./pages/Changelog'), missing: () => import('./pages/Missing'),
};
