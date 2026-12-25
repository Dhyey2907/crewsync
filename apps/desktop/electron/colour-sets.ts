// The colour sets for the pages: [light, dark] for each. Paper is the theme's own look, so it changes nothing.
// The accent colour is a separate choice and stays as it is.
import type {ColourSet} from './laptop-settings';

type Pair = [string, string];
export type Colours = {body: Pair; muted: Pair; card: Pair; popover: Pair; gray: Pair; inverted: Pair; text: Pair; textSoft: Pair; border: Pair; borderStrong: Pair; borderControl: Pair};

export const SET_COLOURS: Record<Exclude<ColourSet, 'paper'>, Colours> = {
  slate: {
    body: ['#F6F8FA', '#1E2227'], muted: ['#ECEFF3', '#191C20'], card: ['#FFFFFF', '#262B31'], popover: ['#FFFFFF', '#2B3138'], gray: ['#DFE4EA', '#333A42'], inverted: ['#22272D', '#EEF2F6'],
    text: ['#22272D', '#E8ECF1'], textSoft: ['#56606B', '#A3ADB8'], border: ['#22272D17', '#EEF2F61A'], borderStrong: ['#CBD3DC', '#4A535E'], borderControl: ['#7A8591', '#75808C'],
  },
  forest: {
    body: ['#F6F9F5', '#1F2521'], muted: ['#EAF0E8', '#1A1F1C'], card: ['#FFFFFF', '#272E29'], popover: ['#FFFFFF', '#2C342F'], gray: ['#DCE5DA', '#343D37'], inverted: ['#232A25', '#EEF4EE'],
    text: ['#232A25', '#E7EDE8'], textSoft: ['#55635A', '#A2AFA5'], border: ['#232A2517', '#EEF4EE1A'], borderStrong: ['#C8D4C7', '#4B564E'], borderControl: ['#78877C', '#75827A'],
  },
  sand: {
    body: ['#FAF5EA', '#2A251D'], muted: ['#F2EAD9', '#231F18'], card: ['#FFFDF7', '#342E24'], popover: ['#FFFDF7', '#3A3328'], gray: ['#E8DDC6', '#423A2D'], inverted: ['#30291D', '#F7F0E1'],
    text: ['#30291D', '#F1E9D8'], textSoft: ['#6A5E48', '#B8AC93'], border: ['#30291D17', '#F7F0E11A'], borderStrong: ['#D9CBAE', '#5C513F'], borderControl: ['#8C7E62', '#8A7D66'],
  },
};
const TOKENS: Array<[string, keyof Colours]> = [
  ['--color-background-body', 'body'], ['--color-background-muted', 'muted'], ['--color-background-card', 'card'], ['--color-background-surface', 'card'], ['--color-background-popover', 'popover'],
  ['--color-background-gray', 'gray'], ['--color-background-inverted', 'inverted'], ['--color-text-primary', 'text'], ['--color-text-secondary', 'textSoft'], ['--color-border', 'border'],
  ['--color-border-emphasized', 'borderStrong'], ['--color-border-control', 'borderControl'],
];
/** The rules that put a colour set over the theme. */
export function setRules(set: ColourSet): string {
  if (set === 'paper') return '';
  return `:root, [data-astryx-theme] {${TOKENS.map(([t, k]) => `${t}: light-dark(${SET_COLOURS[set][k].join(', ')});`).join(' ')}}`;
}
