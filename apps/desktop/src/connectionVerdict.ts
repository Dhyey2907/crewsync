// Where is the problem? In plain words, from what could be reached and what the room knows.
import type {Reach} from '../electron/doctor';

export type Friend = {name: string; online: boolean; lastSeen: number};
export type Verdict = {tone: 'success' | 'warning' | 'error'; title: string; text: string};

export function ago(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} ${h === 1 ? 'hour' : 'hours'} ago` : `${Math.round(h / 24)} ${Math.round(h / 24) === 1 ? 'day' : 'days'} ago`;
}

export function connectionVerdict(r: Reach, isConnected: boolean, friends: Friend[]): Verdict {
  if (!r.internet && !r.relay) return {tone: 'error', title: "It's your internet", text: 'This laptop reaches nothing outside. Check the Wi-Fi, or open a website: some networks want you to sign in first. CrewSync connects again by itself.'};
  if (r.relay === false) return {tone: 'error', title: "It's the relay", text: "Your internet works, but the relay that passes messages along doesn't answer. Your friends notice the same. If it answers for them, your network is blocking it: try a phone hotspot. Your terminal and files keep working."};
  if (!isConnected) return {tone: 'warning', title: 'The room is not connected yet', text: 'Your internet and the relay both work, so this should pass in a few seconds. If not, a firewall, VPN or school network may be blocking live connections: try without the VPN, or a phone hotspot.'};
  const away = friends.filter(f => !f.online);
  if (!away.length) return {tone: 'success', title: 'Everything works', text: friends.length ? 'You and everyone in the room are connected.' : 'You are connected. Nobody else has joined this room yet.'};
  const names = away.map(f => f.name).join(', ');
  return {tone: 'warning', title: 'Your side works', text: `${names} ${away.length === 1 ? "isn't" : "aren't"} connected. On their side CrewSync is closed, the laptop sleeps, or the internet is gone. What you send waits for them.`};
}
