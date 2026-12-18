// A real terminal: xterm.js drawing, node-pty (in the main process) running the shell.
import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';

// Read colours from the theme so the terminal matches the app.
function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || undefined;
  return {
    background: v('--color-background-body'),
    foreground: v('--color-text-primary'),
    cursor: v('--color-text-primary'),
    selectionBackground: v('--color-background-selected') ?? v('--color-background-hover'),
  };
}

export default function Terminal({id}: {id: string}) {
  const host = useRef<HTMLElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const term = new XTerm({
      fontFamily: 'Cascadia Mono, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: themeColors(),
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current as HTMLElement);
    fit.fit();

    const offData = window.crewsync.pty.onData((tid, data) => tid === id && term.write(data));
    const offExit = window.crewsync.pty.onExit((tid, code) => tid === id && term.write(`\r\n[shell ended with code ${code}]\r\n`));
    void window.crewsync.pty.spawn(id, term.cols, term.rows).then(r => {
      if (!r.ok) setError(r.error ?? 'The terminal could not start');
    });
    const input = term.onData(d => window.crewsync.pty.write(id, d));
    const ro = new ResizeObserver(() => {
      fit.fit();
      window.crewsync.pty.resize(id, term.cols, term.rows);
    });
    ro.observe(host.current as HTMLElement);
    return () => {
      ro.disconnect();
      input.dispose();
      offData();
      offExit();
      window.crewsync.pty.kill(id);
      term.dispose();
    };
  }, [id]);

  if (error) {
    return (
      <Text color="secondary" type="code">
        {error}
      </Text>
    );
  }
  return <StackItem size="fill" ref={host} style={{minHeight: 0, minWidth: 0, paddingInlineStart: 'var(--spacing-3)'}} />;
}
