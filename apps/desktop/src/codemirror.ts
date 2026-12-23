// CodeMirror set up to look like the rest of CrewSync, and the marks teammates leave in it:
// their cursors, and the lines that just changed.
import {css} from '@codemirror/lang-css';
import {html} from '@codemirror/lang-html';
import {javascript} from '@codemirror/lang-javascript';
import {json} from '@codemirror/lang-json';
import {markdown} from '@codemirror/lang-markdown';
import {python} from '@codemirror/lang-python';
import {HighlightStyle, syntaxHighlighting} from '@codemirror/language';
import {StateEffect, StateField, type Extension, type Text} from '@codemirror/state';
import {Decoration, EditorView, WidgetType, type DecorationSet} from '@codemirror/view';
import {tags as t} from '@lezer/highlight';

export function languageFor(path: string): Extension {
  const ext = path.toLowerCase().split('.').pop() ?? '';
  if (/^(jsx?|mjs|cjs|tsx?|mts|cts)$/.test(ext)) return javascript({jsx: ext !== 'ts', typescript: /^(m|c)?tsx?$/.test(ext)});
  if (/^(css|scss|less)$/.test(ext)) return css();
  if (/^(html?|vue|svelte|liquid)$/.test(ext)) return html();
  if (/^(json|webmanifest)$/.test(ext)) return json();
  if (/^(md|mdx|markdown)$/.test(ext)) return markdown();
  if (ext === 'py') return python();
  return [];
}

const s = (name: string) => `var(--color-syntax-${name})`;
export const look: Extension = [
  syntaxHighlighting(
    HighlightStyle.define([
      {tag: [t.keyword, t.modifier, t.controlKeyword], color: s('keyword')},
      {tag: [t.string, t.special(t.string), t.regexp], color: s('string')},
      {tag: [t.number, t.bool, t.null], color: s('number')},
      {tag: [t.comment, t.meta], color: s('comment')},
      {tag: [t.function(t.variableName), t.function(t.propertyName)], color: s('function')},
      {tag: [t.typeName, t.className, t.namespace], color: s('type')},
      {tag: t.tagName, color: s('tag')},
      {tag: t.attributeName, color: s('attribute')},
      {tag: t.propertyName, color: s('property')},
      {tag: [t.operator, t.punctuation, t.bracket], color: s('punctuation')},
      {tag: t.heading, fontWeight: 'bold'},
      {tag: t.strong, fontWeight: 'bold'},
      {tag: t.emphasis, fontStyle: 'italic'},
      {tag: [t.link, t.url], color: 'var(--color-text-accent)'},
    ]),
  ),
  EditorView.theme({
    '&': {height: '100%', color: 'var(--color-text-primary)', backgroundColor: 'var(--color-background-surface)', fontSize: '13px'},
    '&.cm-focused': {outline: 'none'},
    '.cm-scroller': {fontFamily: 'var(--font-family-code, Consolas, monospace)', lineHeight: '1.55'},
    '.cm-content': {caretColor: 'var(--color-text-primary)', paddingTop: 'var(--spacing-5)'},
    '.cm-cursor': {borderLeftColor: 'var(--color-text-primary)'},
    '.cm-gutters': {backgroundColor: 'var(--color-background-surface)', color: 'var(--color-text-secondary)', border: 'none'},
    '.cm-activeLine, .cm-activeLineGutter': {backgroundColor: 'color-mix(in srgb, var(--color-text-primary) 5%, transparent)'},
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {backgroundColor: 'var(--color-accent-muted)'},
    '.cm-panels': {backgroundColor: 'var(--color-background-body)', color: 'var(--color-text-primary)'},
    '.cm-tooltip': {backgroundColor: 'var(--color-background-popover)', color: 'var(--color-text-primary)', border: '1px solid var(--color-border-emphasized)'},
    '.cm-mate': {position: 'relative', borderLeft: '2px solid var(--mate)', marginInline: '-1px'},
    '.cm-mate-name': {
      position: 'absolute',
      bottom: '100%',
      left: '-2px',
      padding: '0 var(--spacing-1)',
      borderRadius: 'var(--radius-inner, 4px)',
      backgroundColor: 'var(--color-background-popover)',
      border: '1px solid var(--mate)',
      color: 'var(--color-text-primary)',
      font: '11px/1.4 var(--font-family-body, sans-serif)',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      zIndex: 5,
    },
    '.cm-mate-range': {backgroundColor: 'color-mix(in srgb, var(--mate) 25%, transparent)'},
    '.cm-came-in': {backgroundColor: 'var(--color-syntax-added)'},
  }),
];

// ---- teammates' cursors ----

export type Mate = {id: string; name: string; color: string; line: number; col: number; toLine: number; toCol: number};

class MateCursor extends WidgetType {
  constructor(
    readonly name: string,
    readonly color: string,
  ) {
    super();
  }
  eq(o: MateCursor) {
    return o.name === this.name && o.color === this.color;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-mate';
    el.style.setProperty('--mate', this.color);
    el.setAttribute('aria-label', `${this.name} is here`);
    const label = el.appendChild(document.createElement('span'));
    label.className = 'cm-mate-name';
    label.textContent = this.name; // a teammate's own text: only ever shown as text
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** A place in someone else's version of the file, as close as it gets in mine. */
const placeIn = (doc: Text, line: number, col: number) => {
  const l = doc.line(Math.min(Math.max(1, line), doc.lines));
  return Math.min(l.from + col, l.to);
};

export const setMates = StateEffect.define<Mate[]>();
const matesField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMates)) continue;
      marks = Decoration.set(
        e.value.flatMap(m => {
          const head = placeIn(tr.state.doc, m.line, m.col);
          const other = placeIn(tr.state.doc, m.toLine, m.toCol);
          const [a, b] = head < other ? [head, other] : [other, head];
          return [
            ...(a < b ? [Decoration.mark({class: 'cm-mate-range', attributes: {style: `--mate: ${m.color}`}}).range(a, b)] : []),
            Decoration.widget({widget: new MateCursor(m.name, m.color), side: 1}).range(head),
          ];
        }),
        true,
      );
    }
    return marks;
  },
  provide: f => EditorView.decorations.from(f),
});

// ---- lines that just came in from someone else ----

export const cameIn = StateEffect.define<Array<{from: number; to: number}> | null>();
const cameInField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(cameIn)) continue;
      const starts = new Set<number>();
      for (const r of e.value ?? []) {
        const end = Math.min(r.to, tr.state.doc.length);
        for (let at = Math.min(r.from, end); ; ) {
          const l = tr.state.doc.lineAt(at);
          if (l.from < end || r.from === r.to) starts.add(l.from);
          if (l.to + 1 >= end) break;
          at = l.to + 1;
        }
      }
      marks = Decoration.set([...starts].sort((a, b) => a - b).map(p => Decoration.line({class: 'cm-came-in'}).range(p)));
    }
    return marks;
  },
  provide: f => EditorView.decorations.from(f),
});

export const crewMarks: Extension = [matesField, cameInField];
