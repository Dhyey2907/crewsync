// Managing the team: the host can remove people, hand hosting on and decide who may invite;
// anyone can start a private message from a person's menu.
import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Switch} from '@astryxdesign/core/Switch';
import {ROLES, type ClientMessage, type Member, type RoomState} from '@crewsync/shared';
import {MyProfileButton} from './Profile';
import {SwapDialog} from './ahead/Swap';

type Send = (m: ClientMessage) => boolean;

/** The menu at the end of a person's row: message them privately and, for the host, manage them. */
export function PersonMenu(props: {member: Member; state: RoomState; myId: string; canSend: boolean; send: Send; onMessage: (id: string) => void; canSwap?: boolean}) {
  const {member: m, state, myId} = props;
  const [isSwapping, setIsSwapping] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (m.id === myId) return <MyProfileButton member={m} canSend={props.canSend} send={props.send} />;
  const iHost = state.host === myId;
  const me = state.members.find(x => x.id === myId);
  const canSwap = props.canSend && !!me?.task && !!m.task && !state.extras?.swaps?.some(s => s.state === 'waiting' && [s.from, s.to].some(p => p === myId || p === m.id));
  const items = [
    {label: 'Message privately', onClick: () => props.onMessage(m.id)},
    ...(props.canSwap ? [{label: me?.task && m.task ? 'Swap tasks' : 'Swap tasks (you both need one)', isDisabled: !canSwap, onClick: () => setIsSwapping(true)}] : []),
    ...(iHost
      ? [
          {label: 'Make host', isDisabled: !props.canSend, onClick: () => props.send({type: 'make_host', member: m.id})},
          {
            label: 'Set role',
            items: [
              ...ROLES.map(r => ({label: r, onClick: () => props.send({type: 'set_role', role: r, member: m.id})})),
              {label: 'No role', onClick: () => props.send({type: 'set_role', role: null, member: m.id})},
            ],
          },
          {label: 'Remove from room', variant: 'destructive' as const, isDisabled: !props.canSend, onClick: () => setConfirm(true)},
        ]
      : []),
  ];
  return (
    <>
      <MoreMenu label={`Actions for ${m.name}`} size="sm" items={items} alignment="end" />
      {isSwapping && me && <SwapDialog me={me} other={m} send={props.send} onClose={() => setIsSwapping(false)} />}
      <Dialog isOpen={confirm} onOpenChange={setConfirm} width={420}>
        <VStack gap={3} padding={6}>
          <Heading level={3}>Remove {m.name}?</Heading>
          <Text>
            They leave the room at once: their claims are released, tasks handed to or by them are closed, and their terminal stops showing. To come back they need a new
            invite. Files already on their laptop stay there.
          </Text>
          <HStack gap={2}>
            <Button
              label="Remove"
              variant="primary"
              onClick={() => {
                props.send({type: 'remove_member', member: m.id});
                setConfirm(false);
              }}
            />
            <Button label="Cancel" variant="ghost" onClick={() => setConfirm(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

/** The host's switch for who may make invite codes. Others see a line saying only the host can. */
export function InviteRule(props: {state: RoomState; myId: string; canSend: boolean; send: Send}) {
  const {state, myId} = props;
  if (state.host !== myId) {
    return state.hostOnlyInvites ? <Text color="secondary">Only the host can invite people to this room.</Text> : null;
  }
  return (
    <Switch
      label="Only I can invite people"
      value={!!state.hostOnlyInvites}
      isDisabled={!props.canSend}
      onChange={v => props.send({type: 'host_only_invites', on: v})}
    />
  );
}
