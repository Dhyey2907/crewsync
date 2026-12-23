// The room's note that the host's app passes events on to Discord or Slack. The relay never sends
// anything there itself and never learns the address; this only keeps the crew informed.
import type {ClientMessage, RoomState} from '@crewsync/shared';

export function setBridge(state: RoomState, by: string, msg: Extract<ClientMessage, {type: 'bridge'}>): {error?: string; log?: string} {
  if (state.host !== by) return {error: 'Only the host can do that'};
  const before = state.bridge;
  if (!msg.service) {
    delete state.bridge;
    return before ? {log: "turned off sending to the crew's channel"} : {};
  }
  if (before && before.by === by && before.service === msg.service && before.chat === msg.chat) return {};
  state.bridge = {service: msg.service, chat: msg.chat, by};
  const where = msg.service === 'discord' ? 'Discord' : 'Slack';
  return {log: `turned on sending room events${msg.chat ? ' and public chat' : ''} to the crew's ${where} channel`};
}
