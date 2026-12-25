// Quiet hours: between two times of day no pop-up notices. They still wait inside CrewSync.
import type {LaptopSettings} from './laptop-settings';

export function isQuiet(s: Pick<LaptopSettings, 'quiet' | 'quietFrom' | 'quietTo'>, at: Date): boolean {
  if (!s.quiet || s.quietFrom === s.quietTo) return false;
  const now = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return s.quietFrom < s.quietTo ? now >= s.quietFrom && now < s.quietTo : now >= s.quietFrom || now < s.quietTo;
}
