// Low power mode in the window: the page knows it (see the style below) and background checks come less often.
import {useEffect} from 'react';

let low = false;
const SLOWER = 4;
export const isLowPower = () => low;

export function useLowPower() {
  useEffect(() => {
    const set = (on: boolean) => {
      low = on;
      document.documentElement.toggleAttribute('data-low-power', on);
    };
    const style = document.createElement('style');
    // Not zero: some parts wait for an animation to end before they go away.
    style.textContent = '[data-low-power] *,[data-low-power] *::before,[data-low-power] *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}';
    document.head.append(style);
    void window.crewsync.lowPower.get().then(set);
    const off = window.crewsync.lowPower.onChange(set);
    return () => (off(), style.remove());
  }, []);
}

/** Like setInterval, but four times slower in low power mode, also when that changes meanwhile. Returns how to stop. */
export function every(ms: number, fn: () => void, isSlow: () => boolean = isLowPower): () => void {
  let since = 0;
  const t = setInterval(() => {
    since++;
    if (isSlow() && since < SLOWER) return;
    since = 0;
    fn();
  }, ms);
  return () => clearInterval(t);
}
