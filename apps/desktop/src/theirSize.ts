// A teammate's terminal shown here has to be as wide and high as theirs, or lines break in the wrong places.
// Their size comes with what they send; the letters shrink until it fits.
import type {Terminal} from '@xterm/xterm';
import type {FitAddon} from '@xterm/addon-fit';

export function followSize(term: Terminal, fit: FitAddon, host: HTMLElement): () => void {
  const full = term.options.fontSize ?? 13;
  let theirs = false;
  let frame = 0;
  const apply = () => {
    if (!theirs) return fit.fit(); // an older CrewSync doesn't say
    const screen = host.querySelector<HTMLElement>('.xterm-screen');
    if (!screen?.clientWidth || !host.clientWidth) return;
    const now = term.options.fontSize ?? full;
    const room = Math.min((host.clientWidth - 24) / screen.clientWidth, host.clientHeight / screen.clientHeight);
    const size = Math.max(6, Math.min(full, Math.floor(now * room * 2) / 2));
    if (size !== now) term.options.fontSize = size;
  };
  const soon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(apply);
  };
  term.options.windowOptions = {setWinSizeChars: true}; // otherwise xterm drops the size before we see it
  const handler = term.parser.registerCsiHandler({final: 't'}, p => {
    const [what, rows, cols] = p as number[];
    if (what !== 8) return false;
    theirs = true;
    if (rows >= 2 && rows <= 300 && cols >= 10 && cols <= 600 && (rows !== term.rows || cols !== term.cols)) {
      term.resize(cols, rows);
      soon();
    }
    return true;
  });
  const ro = new ResizeObserver(soon);
  ro.observe(host);
  return () => {
    cancelAnimationFrame(frame);
    ro.disconnect();
    handler.dispose();
  };
}
