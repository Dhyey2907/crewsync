// The two small scripts CrewSync runs inside the page it shows. They run in their own isolated world, so
// the page's scripts can't call or change them, and they only hand back plain data.
// Each is turned into text with toString(): keep them free of imports and outside names.

type PickerWindow = Window & {__crewPick?: {stop: () => void}; __crewPins?: {remove: () => void}};

/** Highlights what the mouse is over; resolves with a description of the element that gets clicked. */
export function pagePicker(): Promise<unknown> {
  const w = window as PickerWindow;
  w.__crewPick?.stop();
  return new Promise(resolve => {
    const host = document.createElement('div');
    host.setAttribute('popover', 'manual');
    host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:visible;z-index:2147483647';
    const root = host.attachShadow({mode: 'closed'});
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;display:none;box-sizing:border-box;border:2px solid #8b5cf6;background:rgba(139,92,246,.14);border-radius:4px;pointer-events:none';
    const label = document.createElement('div');
    label.style.cssText = 'position:fixed;display:none;font:12px/18px system-ui,sans-serif;color:#fff;background:#6d28d9;border-radius:4px;padding:1px 6px;pointer-events:none;white-space:nowrap';
    root.append(box, label);
    document.documentElement.append(host);
    try {
      host.showPopover();
    } catch {
      // still shown, only not above the page's own dialogs
    }

    const pickable = (e: Event): Element | null => {
      const t = e.target instanceof Element ? e.target : null;
      const el = t?.closest('svg') ?? t;
      return el && el !== host ? el : null;
    };
    const one = (s: string) => {
      try {
        return document.querySelectorAll(s).length === 1;
      } catch {
        return false;
      }
    };
    const selectorOf = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && parts.length < 8; e = e.parentElement) {
        const tag = CSS.escape(e.localName);
        if (e.id && one(`#${CSS.escape(e.id)}`)) {
          parts.unshift(`#${CSS.escape(e.id)}`);
          return parts.join(' > ');
        }
        const test = e.getAttribute('data-testid');
        const same = e.parentElement ? [...e.parentElement.children].filter(c => c.localName === e!.localName) : [];
        const cls = [...e.classList].filter(c => c.length < 40).slice(0, 2);
        parts.unshift(
          tag +
            (test ? `[data-testid="${CSS.escape(test)}"]` : cls.map(c => `.${CSS.escape(c)}`).join('')) +
            (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''),
        );
        if (one(parts.join(' > '))) break;
      }
      return parts.join(' > ');
    };
    const openTag = (el: Element) => (el.cloneNode(false) as Element).outerHTML.replace(/<\/[^>]*>$/, '').slice(0, 200);
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      const copy = el.cloneNode(true) as Element;
      // Never read out what sits in password or hidden fields.
      for (const i of [copy, ...copy.querySelectorAll('input')]) if (i.matches('input[type=password],input[type=hidden]')) i.removeAttribute('value');
      for (const i of copy.querySelectorAll('script,style')) i.textContent = '';
      const around: string[] = [];
      for (let p = el.parentElement; p && around.length < 4 && p !== document.documentElement; p = p.parentElement) around.unshift(openTag(p));
      return {
        page: location.pathname + location.search,
        title: document.title,
        tag: el.localName,
        selector: selectorOf(el),
        text: (el instanceof HTMLElement ? el.innerText : el.textContent ?? '') || el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') || '',
        markup: copy.outerHTML.slice(0, 6000),
        around: around.join(' '),
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
      };
    };

    const move = (e: Event) => {
      const el = pickable(e);
      if (!el) return;
      const r = el.getBoundingClientRect();
      Object.assign(box.style, {display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px`});
      label.textContent = `${el.localName}  ${Math.round(r.width)} × ${Math.round(r.height)}`;
      Object.assign(label.style, {display: 'block', left: `${Math.max(2, r.x)}px`, top: `${r.y > 24 ? r.y - 22 : r.y + 4}px`});
    };
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const down = (e: Event) => {
      swallow(e);
      if ((e as PointerEvent).button !== 0) return;
      const el = pickable(e);
      if (!el) return;
      const data = describe(el);
      // The click that belongs to this press must not reach the page either, so listen a moment longer.
      box.style.display = label.style.display = 'none';
      setTimeout(() => done(data), 250);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      swallow(e);
      done({stop: true});
    };
    const quiet = ['mousedown', 'mouseup', 'pointerup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'dragstart', 'submit'];
    let isDone = false;
    const done = (v: unknown) => {
      if (isDone) return;
      isDone = true;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      for (const t of quiet) window.removeEventListener(t, swallow, true);
      host.remove();
      delete w.__crewPick;
      resolve(v);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    for (const t of quiet) window.addEventListener(t, swallow, {capture: true, passive: false});
    w.__crewPick = {stop: () => done({cancelled: true})};
  });
}

/** Numbered pins on the places already marked. An empty list takes them away. */
export function pagePins(pins: Array<{n: number; selector: string; page: string}>): void {
  const w = window as PickerWindow;
  w.__crewPins?.remove();
  const here = pins.filter(p => p.page === location.pathname + location.search);
  if (!here.length) return;
  const host = document.createElement('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646';
  const root = host.attachShadow({mode: 'closed'});
  const drawn = here.map(p => {
    const el = document.createElement('div');
    el.textContent = String(p.n);
    el.style.cssText = 'position:fixed;display:none;min-width:20px;height:20px;box-sizing:border-box;padding:0 5px;border-radius:10px;font:600 12px/20px system-ui,sans-serif;text-align:center;color:#fff;background:#6d28d9;pointer-events:none';
    root.append(el);
    return {el, selector: p.selector};
  });
  const place = () => {
    for (const d of drawn) {
      let r: DOMRect | undefined;
      try {
        r = document.querySelector(d.selector)?.getBoundingClientRect();
      } catch {
        // the selector no longer fits this page
      }
      if (!r || !r.width) d.el.style.display = 'none';
      else Object.assign(d.el.style, {display: 'block', left: `${Math.max(2, r.x - 8)}px`, top: `${Math.max(2, r.y - 8)}px`});
    }
  };
  place();
  const timer = setInterval(place, 400);
  window.addEventListener('scroll', place, true);
  document.documentElement.append(host);
  w.__crewPins = {
    remove: () => {
      clearInterval(timer);
      window.removeEventListener('scroll', place, true);
      host.remove();
      delete w.__crewPins;
    },
  };
}
