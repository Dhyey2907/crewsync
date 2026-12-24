// Scripts CrewSync runs inside the person's own app, in the same isolated world as the picker: change words by
// clicking them, and try other colours and fonts. They only hand back plain data.
// Each is turned into text with toString(): keep them free of imports and outside names.

type ToolWindow = Window & {__crewText?: {stop: () => void}; __crewTune?: {apply: (t: unknown) => void}};

/** Click words, type new ones, Enter. Resolves with one change at a time, or {stop: true} on Escape. */
export function textEditor(): Promise<unknown> {
  const w = window as ToolWindow;
  w.__crewText?.stop();
  return new Promise(resolve => {
    const host = document.createElement('div');
    host.setAttribute('popover', 'manual');
    host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:visible;z-index:2147483647';
    const root = host.attachShadow({mode: 'closed'});
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;display:none;box-sizing:border-box;border:2px solid #8b5cf6;border-radius:4px;pointer-events:none';
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', 'New words');
    field.style.cssText = 'position:fixed;display:none;box-sizing:border-box;border:2px solid #8b5cf6;border-radius:4px;background:#fff;color:#111;padding:2px 6px;margin:0;resize:none;overflow:hidden;outline:none;pointer-events:auto';
    root.append(box, field);
    document.documentElement.append(host);
    try {
      host.showPopover();
    } catch {
      // still usable, only not above the page's own dialogs
    }
    let node: Text | null = null;
    let was = '';
    const textAt = (e: MouseEvent): Text | null => {
      const n = document.caretRangeFromPoint(e.clientX, e.clientY)?.startContainer;
      if (!(n instanceof Text) || !n.data.trim() || !n.parentElement || n.parentElement.closest('script,style,textarea')) return null;
      const r = document.createRange();
      r.selectNodeContents(n);
      const inside = [...r.getClientRects()].some(b => e.clientX >= b.left - 3 && e.clientX <= b.right + 3 && e.clientY >= b.top - 3 && e.clientY <= b.bottom + 3);
      return inside ? n : null;
    };
    const around = (n: Text) => {
      const r = document.createRange();
      r.selectNodeContents(n);
      return r.getBoundingClientRect();
    };
    const swallow = (e: Event) => {
      if (e.composedPath()[0] === field || e.target === host) return void e.stopImmediatePropagation();
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const move = (e: Event) => {
      if (node) return;
      const n = textAt(e as MouseEvent);
      if (!n) return void (box.style.display = 'none');
      const r = around(n);
      Object.assign(box.style, {display: 'block', left: `${r.x - 4}px`, top: `${r.y - 2}px`, width: `${r.width + 8}px`, height: `${r.height + 4}px`});
    };
    const commit = () => {
      const n = node;
      if (!n) return;
      node = null;
      field.style.display = 'none';
      const next = field.value.replace(/\s+/g, ' ').trim();
      if (!next || next === was) return;
      const [, head, tail] = n.data.match(/^(\s*)[\s\S]*?(\s*)$/)!;
      n.data = head + next + tail;
      done({old: was, text: next, page: location.pathname, tag: n.parentElement?.localName ?? ''});
    };
    const down = (e: Event) => {
      if (e.composedPath()[0] === field || e.target === host) return void e.stopImmediatePropagation();
      swallow(e);
      if ((e as PointerEvent).button !== 0) return;
      if (node) return commit();
      const n = textAt(e as MouseEvent);
      if (!n) return;
      node = n;
      was = n.data.replace(/\s+/g, ' ').trim();
      const r = around(n);
      const s = getComputedStyle(n.parentElement!);
      box.style.display = 'none';
      field.value = was;
      Object.assign(field.style, {display: 'block', font: s.font, letterSpacing: s.letterSpacing, left: `${Math.max(0, r.x - 8)}px`, top: `${Math.max(0, r.y - 4)}px`, width: `${Math.min(innerWidth - Math.max(0, r.x - 8), Math.max(140, r.width + 48))}px`, height: `${Math.max(30, r.height + 10)}px`});
      setTimeout(() => (field.focus(), field.select()), 0);
    };
    const key = (e: KeyboardEvent) => {
      const inField = !!node;
      if (e.key === 'Escape') {
        swallow(e);
        e.preventDefault();
        if (!inField) return done({stop: true});
        node = null;
        field.style.display = 'none';
      } else if (inField) {
        e.stopImmediatePropagation();
        if (e.key === 'Enter') (e.preventDefault(), commit());
      }
    };
    const quiet = ['mousedown', 'mouseup', 'pointerup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'dragstart', 'submit', 'keyup', 'keypress'];
    const hide = () => !node && (box.style.display = 'none');
    let isDone = false;
    const done = (v: unknown) => {
      if (isDone) return;
      isDone = true;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', hide, true);
      for (const t of quiet) window.removeEventListener(t, swallow, true);
      host.remove();
      delete w.__crewText;
      resolve(v);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('scroll', hide, true);
    for (const t of quiet) window.addEventListener(t, swallow, {capture: true, passive: false});
    w.__crewText = {stop: () => done({cancelled: true})};
  });
}

/**
 * Reads the colours the page's own styles use and gets ready to try others. `canonOf` is source-edit's canon as text.
 * Resolves with {colours: [{value, names, uses}], corners, fonts}.
 */
export function styleReader(colour: string, canon: (s: string) => string | null): unknown {
  const w = window as ToolWindow;
  w.__crewTune?.apply(null);
  const COLOUR = new RegExp(colour, 'gi');
  type Entry = {style: CSSStyleDeclaration; prop: string; value: string; prio: string};
  const entries: Entry[] = [];
  const colours = new Map<string, {names: Set<string>; role: string; uses: number}>();
  let corners = false;
  const read = (rules: CSSRuleList) => {
    for (const r of rules) {
      const style = (r as CSSStyleRule).style as CSSStyleDeclaration | undefined;
      if (style && r instanceof CSSStyleRule) {
        const here = new Set<string>();
        for (const prop of style) {
          const value = style.getPropertyValue(prop);
          const isShape = prop === 'font-size' || prop === 'font-family' || /^border-.*-radius$/.test(prop);
          const found = (value.match(COLOUR) ?? []).map(canon).filter(c => !!c && !c.endsWith(',0')) as string[];
          if (!found.length && !isShape) continue;
          if (value && entries.length < 20_000) entries.push({style, prop, value, prio: style.getPropertyPriority(prop)});
          if (/radius$/.test(prop) && /[1-9]\d*(\.\d+)?(px|rem)/.test(value)) corners = true;
          for (const c of found) {
            const at = colours.get(c) ?? {names: new Set<string>(), role: '', uses: 0};
            at.role ||= prop.startsWith('--') ? '' : prop.startsWith('background') ? 'Background' : /^(border|outline)/.test(prop) ? 'Line' : /shadow/.test(prop) ? 'Shadow' : 'Text';
            if (prop.startsWith('--')) at.names.add(prop.slice(2));
            if (!here.has(c)) at.uses++;
            here.add(c);
            colours.set(c, at);
          }
        }
      }
      const inner = (r as CSSGroupingRule).cssRules;
      if (inner?.length) read(inner);
    }
  };
  for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    try {
      read(s.cssRules);
    } catch {
      // from another site: not this project's
    }
  }
  const rootStyle = document.documentElement.style;
  const first = {size: rootStyle.fontSize, body: document.body?.style.fontFamily ?? ''};
  const scale = (v: string, by: number) => v.replace(/(\d*\.?\d+)(px|rem|pt)\b/g, (all, n, unit) => (unit === 'px' && +n >= 100 ? all : `${Math.round(+n * by * 1000) / 1000}${unit}`));
  const apply = (raw: unknown) => {
    const t = (raw ?? {}) as {colours?: Record<string, string>; size?: number; corners?: number; font?: string};
    const map = t.colours ?? {};
    const size = t.size ?? 1;
    let hasSize = false;
    for (const e of entries) {
      let v = e.value.replace(COLOUR, c => {
        const k = canon(c);
        return k && Object.hasOwn(map, k) ? `rgba(${map[k]})` : c;
      });
      if (e.prop === 'font-size') ((v = scale(v, size)), (hasSize = true));
      else if (e.prop === 'font-family' && t.font && !/mono|code|consol/i.test(e.value)) v = t.font;
      else if (/radius$/.test(e.prop)) v = scale(v, t.corners ?? 1);
      if (e.style.getPropertyValue(e.prop) !== v) e.style.setProperty(e.prop, v, e.prio);
    }
    rootStyle.fontSize = !hasSize && size !== 1 ? `${size * 100}%` : first.size;
    if (document.body) document.body.style.fontFamily = t.font || first.body;
  };
  w.__crewTune = {apply};
  return {
    colours: [...colours].map(([value, c]) => ({value, names: [...c.names].slice(0, 3), role: c.role, uses: c.uses})).sort((a, b) => b.names.length - a.names.length || b.uses - a.uses).slice(0, 24),
    corners,
  };
}
