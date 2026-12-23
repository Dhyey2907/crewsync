// Terminal colours that follow the app's look. xterm draws on its own, so it needs real colours (not CSS
// variables) and has to be told when the look changes.
import type {ITheme, Terminal} from '@xterm/xterm';

/** What a colour token comes out as right now, light or dark. */
function resolved(token: string): string {
  const themed = document.querySelector('[data-astryx-theme]') ?? document.body;
  const probe = document.createElement('i');
  probe.style.color = `var(${token})`;
  probe.style.display = 'none';
  themed.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
}

export const isDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

// The 16 colours programs print with, dark enough to read on the light background.
const LIGHT: ITheme = {
  black: '#24292f', red: '#b3261e', green: '#1a6b34', yellow: '#7a5200', blue: '#0a56b8', magenta: '#8a2fa0', cyan: '#0f6674', white: '#57606a',
  brightBlack: '#57606a', brightRed: '#a01c15', brightGreen: '#145a2a', brightYellow: '#694600', brightBlue: '#08479a', brightMagenta: '#74258a', brightCyan: '#0b5561', brightWhite: '#24292f',
};

export function terminalLook(): {theme: ITheme; minimumContrastRatio: number} {
  const dark = isDark();
  return {
    theme: {
      ...(dark ? {} : LIGHT),
      background: resolved('--color-background-body'),
      foreground: resolved('--color-text-primary'),
      cursor: resolved('--color-text-primary'),
      cursorAccent: resolved('--color-background-body'),
      selectionBackground: resolved('--color-accent-muted'),
    },
    // AI tools print colours chosen for dark terminals; xterm darkens the ones that would be unreadable in light.
    minimumContrastRatio: dark ? 1 : 4.5,
  };
}

const LOOK_EVENT = 'crewsync-look';
/** Called by the theme once it has drawn the new accent. */
export const lookChanged = () => window.dispatchEvent(new Event(LOOK_EVENT));

/** Keep a terminal in step with the look. Returns how to stop. */
export function followLook(term: Terminal): () => void {
  const apply = () => requestAnimationFrame(() => Object.assign(term.options, terminalLook()));
  const media = matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', apply);
  window.addEventListener(LOOK_EVENT, apply);
  return () => {
    media.removeEventListener('change', apply);
    window.removeEventListener(LOOK_EVENT, apply);
  };
}
