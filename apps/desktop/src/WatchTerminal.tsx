// Someone else's terminal, live and read-only: you watch, you can't type into it.
import {useEffect, useRef} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import {StackItem} from '@astryxdesign/core/Layout';
import {xtermOptions} from './Terminal';
import {followLook} from './termLook';
import {followSize} from './theirSize';
import type {TermStore} from './useRoom';

export default function WatchTerminal({from, store}: {from: string; store: TermStore}) {
  const host = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const term = new XTerm({...xtermOptions(), disableStdin: true, cursorBlink: false, cols: 120, rows: 30});
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current as HTMLElement);
    fit.fit();
    const offLook = followLook(term);
    const offSize = followSize(term, fit, host.current);
    term.write(store.history(from));
    const off = store.subscribe((f, data) => {
      if (f !== from) return;
      if (data === null) term.write('\r\n[stopped sharing their terminal]\r\n');
      else term.write(data);
    });
    return () => {
      off();
      offLook();
      offSize();
      term.dispose();
    };
  }, [from, store]);
  return <StackItem size="fill" ref={host} style={{minHeight: 0, minWidth: 0, overflow: 'auto', paddingInline: 'var(--spacing-2)'}} />;
}
