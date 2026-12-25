// A real terminal: xterm.js drawing, node-pty (in the main process) running the shell.
import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {StackItem} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {followLook, terminalLook} from './termLook';


export const xtermOptions = () => ({
  fontFamily: '"Cascadia Mono", Consolas, Menlo, "SF Mono", "DejaVu Sans Mono", monospace',
  fontSize: 13,
  ...terminalLook(), // the app's colours, light or dark
  allowProposedApi: false,
});

/** What each terminal shows now, as plain lines (a bug snapshot can include it). */
export const terminalText = new Map<string, (lines: number) => string>();

/** Your own terminal. `onOutput` is called each time something new is on its screen (used to share it with the room). */
export default function Terminal({id, onOutput, isHidden}: {id: string; onOutput?: (term: XTerm) => void; isHidden?: boolean}) {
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
    const offLook = followLook(term);

    const offData = window.crewsync.pty.onData((tid, data) => {
      if (tid !== id) return;
      term.write(data, () => output.current?.(term));
    });
    const offExit = window.crewsync.pty.onExit((tid, code) => tid === id && term.write(`\r\n[shell ended with code ${code}]\r\n`));
    void window.crewsync.pty.spawn(id, term.cols, term.rows).then(r => {
      if (!r.ok) setError(r.error ?? 'The terminal could not start');
    });
    const input = term.onData(d => window.crewsync.pty.write(id, d));
    // Once the dragging stops: every new size makes the program draw its whole screen again, for teammates too.
    let settle: ReturnType<typeof setTimeout> | undefined;
    let size = '';
    const ro = new ResizeObserver(() => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        const box = host.current;
        // Folded away or just opening: a terminal a few letters wide would wreck what is on it.
        if (!box || box.clientWidth < 160 || box.clientHeight < 40) return;
        fit.fit();
        const now = `${term.cols}x${term.rows}`;
        if (now === size) return;
        size = now;
        window.crewsync.pty.resize(id, term.cols, term.rows);
      }, 80);
    });
    ro.observe(host.current as HTMLElement);
    return () => {
      clearTimeout(settle);
      ro.disconnect();
      terminalText.delete(id);
      input.dispose();
      offData();
      offExit();
      offLook();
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
  return <StackItem size="fill" ref={host} style={{flex: '1 1 0', minHeight: 0, minWidth: 0, overflow: 'hidden', paddingInlineStart: 'var(--spacing-3)', display: isHidden ? 'none' : undefined}} />;
}
