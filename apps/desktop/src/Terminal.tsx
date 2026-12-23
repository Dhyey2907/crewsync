// A real terminal: xterm.js drawing, node-pty (in the main process) running the shell.
import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';

// Read colours from the theme so the terminal matches the app.
export function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim() || undefined;
  return {
    background: v('--color-background-body'),
    foreground: v('--color-text-primary'),
    cursor: v('--color-text-primary'),
    selectionBackground: v('--color-background-selected') ?? v('--color-background-hover'),
  };
}

export const xtermOptions = () => ({
  fontFamily: 'Cascadia Mono, Consolas, monospace',
  fontSize: 13,
  theme: themeColors(),
  allowProposedApi: false,
});

/** What each terminal shows now, as plain lines (a bug snapshot can include it). */
export const terminalText = new Map<string, (lines: number) => string>();

/** Your own terminal. `onOutput` gets everything the shell prints (used to share it with the room). */
export default function Terminal({id, onOutput, isHidden}: {id: string; onOutput?: (data: string) => void; isHidden?: boolean}) {
  const output = useRef(onOutput);
  output.current = onOutput;
  const host = useRef<HTMLElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const term = new XTerm({...xtermOptions(), cursorBlink: true});
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current as HTMLElement);
    fit.fit();
    terminalText.set(id, n => {
      const b = term.buffer.active;
      const out: string[] = [];
      for (let i = Math.max(0, b.length - n - term.rows); i < b.length; i++) {
        const l = b.getLine(i);
        const text = l?.translateToString(true) ?? '';
        if (l?.isWrapped && out.length) out[out.length - 1] += text;
        else out.push(text);
      }
      return out.join('\n').trimEnd().split('\n').slice(-n).join('\n');
    });

    const offData = window.crewsync.pty.onData((tid, data) => {
      if (tid !== id) return;
      term.write(data);
      output.current?.(data);
    });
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
      terminalText.delete(id);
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
  // Hidden terminals stay mounted (their shell keeps running); they refit when shown again.
  return <StackItem size="fill" ref={host} style={{minHeight: 0, minWidth: 0, paddingInlineStart: 'var(--spacing-3)', display: isHidden ? 'none' : undefined}} />;
}
