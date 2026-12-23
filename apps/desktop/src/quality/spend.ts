// What CrewSync's background questions to your AI cost, added to the same daily total as your AI's sessions.
const KEY = 'crewsync.spend'; // shared with useSpendToday in ../Together.tsx

type Spend = {day: string; total: number; last: number};
const read = (): Spend => {
  const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Spend | null;
  const day = new Date().toDateString();
  return s ? (s.day === day ? s : {...s, day, total: 0}) : {day, total: 0, last: 0};
};

export const spentSoFar = () => read().total;

export function addSpend(costUSD: number | undefined) {
  if (!costUSD) return;
  const s = read();
  s.total += costUSD;
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent('crewsync:spend', {detail: s.total}));
}
