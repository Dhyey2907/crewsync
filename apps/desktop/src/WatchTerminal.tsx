// Someone else's terminal, live and read-only: you watch, you can't type into it.
import {useEffect, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {useLaptopSettings} from './Look';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import {StackItem} from '@astryxdesign/core/Layout';
import {xtermOptions} from './Terminal';
import {followLook} from './termLook';
import {followSize, THEIR_BOX} from './theirSize';
import type {TermStore} from './useRoom';

export default function WatchTerminal({from, store, onQuote}: {from: string; store: TermStore; onQuote?: (picked: string) => void}) {
  const [settings] = useLaptopSettings();
  const [picked, setPicked] = useState('');
  const host = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const term = new XTerm({...xtermOptions(), disableStdin: true, cursorBlink: false, cols: 120, rows: 30});
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current as HTMLElement);
    fit.fit();
    const offPick = term.onSelectionChange(() => setPicked(term.getSelection().trim()));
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
      offPick.dispose();
      offLook();
      offSize();
      term.dispose();
    };
  }, [from, store]);
  return (
    <StackItem size="fill" style={{position: 'relative', minHeight: 0}}>
      <StackItem ref={host} style={{...THEIR_BOX, height: '100%'}} />
      {picked && onQuote && settings?.quoteTerminal && (
        <Button label="Quote in chat" size="sm" variant="primary" style={{position: 'absolute', right: 'var(--spacing-4)', bottom: 'var(--spacing-3)', zIndex: 2}} onClick={() => onQuote(picked)} />
      )}
    </StackItem>
  );
}
