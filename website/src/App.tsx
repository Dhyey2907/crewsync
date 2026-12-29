import {Theme} from '@astryxdesign/core/theme';
import type {ComponentType} from 'react';
import type {PageId} from './data/site';
import {Shell} from './parts/Shell';
import {siteTheme} from './theme/site.js';

export const App = ({id, Page}: {id: PageId; Page: ComponentType}) => <Theme theme={siteTheme}><Shell page={id}><Page /></Shell></Theme>;
