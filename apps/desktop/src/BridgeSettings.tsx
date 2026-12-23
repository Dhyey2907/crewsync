// The crew's Discord or Slack channel: the host's settings, the quiet line near the chat, and the part
// that notices room events while this window is open and passes them to the sender.
import {useCallback, useEffect, useRef, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {activeBridge, bridgeLines, type BridgeEvent, type BridgeService, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {BridgeAction, BridgeView} from '../electron/bridge';

const serviceName = (s: BridgeService) => (s === 'discord' ? 'Discord' : 'Slack');
const EVENTS: Array<{value: BridgeEvent; label: string}> = [
  {value: 'people', label: 'People joining and leaving'},
  {value: 'tasks', label: 'Tasks started and finished'},
  {value: 'handoffs', label: 'Handoffs'},
  {value: 'board', label: 'The board'},
  {value: 'notes', label: 'Notes'},
  {value: 'chat', label: 'Chat to everyone'},
];

/** Shown near the chat, to everyone in the room, while public chat is passed on. */
export function BridgeNote({state}: {state: RoomState | null}) {
  const b = state && activeBridge(state);
  if (!b?.chat) return null;
  return (
    <Text type="supporting" color="secondary">
      {`Messages to everyone also go to the crew's ${serviceName(b.service)} channel. Private ones don't.`}
    </Text>
  );
}

/** The host's settings, kept at the top of the window so events go out whatever panel is open. */
export function useBridge(state: RoomState | null, myId: string | undefined, roomId: string | undefined, connected: boolean, send: (m: ClientMessage) => boolean) {
  const [view, setView] = useState<BridgeView | null>(null);
  const run = useCallback(async (a: BridgeAction) => {
    const r = await window.crewsync.bridge(a);
    setView(r);
    return r;
  }, []);
  useEffect(() => {
    setView(null);
    if (!roomId) return;
    void run({do: 'get'});
    return window.crewsync.onBridgeChanged(() => void run({do: 'get'}));
  }, [roomId, run]);

  // First tell the room, so everyone can see it before anything goes out.
  const host = !!myId && state?.host === myId;
  const service = view?.on && host ? view.service : null;
  const chat = !!service && !!view?.events.includes('chat');
  const told = state?.bridge?.by === myId ? state?.bridge : undefined;
  const right = service ? told?.service === service && told.chat === chat : !told;
  useEffect(() => {
    if (connected && host && view && !right) send({type: 'bridge', service, chat});
  }, [connected, host, !!view, right, service, chat, send]);

  // Then pass on what changed since the last state. The first state seen is only a starting point.
  const last = useRef<RoomState | null>(null);
  useEffect(() => {
    const before = last.current;
    last.current = state;
    if (!before || !state || before.roomId !== state.roomId || !service || !view) return;
    if (activeBridge(before)?.service !== service || activeBridge(state)?.service !== service) return;
    const events = view.events.filter(e => e !== 'chat' || (activeBridge(before)?.chat && activeBridge(state)?.chat));
    const lines = bridgeLines(before, state, events);
    if (lines.length) void window.crewsync.bridge({do: 'send', lines});
  }, [state, service, view]);

  return {view, run, host, waiting: !!service && connected && !right};
}

export function BridgeSettings({bridge, state}: {bridge: ReturnType<typeof useBridge>; state: RoomState | null}) {
  const {view, run, host, waiting} = bridge;
  const [address, setAddress] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A relay from before this feature ignores the notice. Then nothing is sent, so say why.
  const [old, setOld] = useState(false);
  useEffect(() => {
    setOld(false);
    if (!waiting) return;
    const t = setTimeout(() => setOld(true), 5000);
    return () => clearTimeout(t);
  }, [waiting]);

  const now = state && activeBridge(state);
  const title = (
    <Text type="label" color="secondary">
      The crew's channel
    </Text>
  );
  if (!host) {
    if (!now) return null;
    return (
      <VStack gap={2}>
        {title}
        <Text color="secondary">
          {`${state?.members.find(m => m.id === now.by)?.name ?? 'The host'} sends room events${now.chat ? ' and chat to everyone' : ''} to the crew's ${serviceName(now.service)} channel. Private messages, terminals and files never go there.`}
        </Text>
      </VStack>
    );
  }
  if (!view) return null;

  const press = async (a: BridgeAction, done?: string) => {
    setBusy(true);
    setNote(null);
    const r = await run(a);
    setBusy(false);
    setNote(r.ok ? (done ?? null) : (r.error ?? 'Something went wrong'));
    return r.ok;
  };
  return (
    <VStack gap={4}>
      {title}
      <Switch
        label="Send room events to Discord or Slack"
        description="Only while CrewSync is open on this laptop. Never private messages, terminals, files, or anything that looks like a password or key. Everyone in the room can see that this is on."
        value={view.on}
        isDisabled={busy || !view.service}
        onChange={v => void press({do: 'set', on: v})}
      />
      {view.problem && <Text>{view.problem}</Text>}
      {old && <Text>This room's relay is older and can't tell the crew yet, so nothing is sent.</Text>}
      {view.service ? (
        <>
          <CheckboxList label="What to send" density="compact" value={view.events} isDisabled={busy} onChange={v => void press({do: 'set', events: v as BridgeEvent[]})}>
            {EVENTS.map(e => (
              <CheckboxListItem key={e.value} value={e.value} label={e.label} />
            ))}
          </CheckboxList>
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              {view.kept
                ? `The ${serviceName(view.service)} address is saved on this laptop only, encrypted.`
                : `This laptop can't store the ${serviceName(view.service)} address safely, so CrewSync forgets it when it closes.`}
            </Text>
            <HStack gap={2}>
              <Button label="Send a test message" size="sm" isDisabled={busy} onClick={() => void press({do: 'test'}, 'Sent. Look in the channel.')} />
              <Button label="Forget the address" size="sm" isDisabled={busy} onClick={() => void press({do: 'forget'})} />
            </HStack>
          </VStack>
        </>
      ) : (
        <VStack gap={3}>
          <TextInput
            label="Webhook address"
            description="In Discord: channel settings, Integrations, Webhooks. In Slack: an app with incoming webhooks. Anyone with this address can post in the channel, so it stays on this laptop."
            type="password"
            autoComplete="off"
            value={address}
            onChange={setAddress}
          />
          <HStack>
            <Button
              label="Save address"
              size="sm"
              isDisabled={busy || !address.trim()}
              onClick={() => void press({do: 'save', address}).then(ok => ok && setAddress(''))}
            />
          </HStack>
        </VStack>
      )}
      {note && <Text color="secondary">{note}</Text>}
    </VStack>
  );
}
