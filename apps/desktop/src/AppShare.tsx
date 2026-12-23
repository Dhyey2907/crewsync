// "Share your running app": the sign while it is on, the question before it starts, and opening a teammate's.
import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import type {RoomState} from '@crewsync/shared';
import type {AppShareView} from '../electron/app-share';
import type {BrowserState} from '../electron/browser';
import type {RoomStatus} from './useRoom';

const NOTHING: AppShareView = {mine: null, watching: [], others: []};

export function useAppShare(): AppShareView {
  const [view, setView] = useState(NOTHING);
  useEffect(() => {
    void window.crewsync.appShare.view().then(setView);
    return window.crewsync.appShare.onChanged(setView);
  }, []);
  return view;
}

/** In the top bar for as long as your app is shared, whatever tab you are on. */
export function AppShareSign({status, state}: {status: RoomStatus; state: RoomState | null}) {
  const share = useAppShare();
  const isOut = status === 'no-room' || status === 'paused';
  // Leaving the room or pausing sharing ends this too.
  useEffect(() => {
    if (isOut) void window.crewsync.appShare.leave();
  }, [isOut]);
  if (!share.mine) return null;
  const names = share.watching.map(id => state?.members.find(m => m.id === id)?.name).filter(Boolean);
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant="warning" label="Shared" />
      <Text type="supporting" weight="semibold">
        {names.length ? `Your app is being shared, open at ${names.join(', ')}` : 'Your app is being shared'}
      </Text>
      <Button label="Stop sharing" size="sm" onClick={() => void window.crewsync.appShare.stop()} />
    </HStack>
  );
}

export function AppShareControls(props: {view: BrowserState | null; state: RoomState | null; canShare: boolean; say: (text: string) => void}) {
  const share = useAppShare();
  const [isAsking, setIsAsking] = useState(false);
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? 'A teammate';
  const others = share.others.filter(o => props.state?.members.some(m => m.id === o.member && m.online && !m.hasLeft));
  const url = props.view?.sharedFrom ? null : props.view?.url;
  const isOpen = !!url && !props.view?.error;
  return (
    <>
      {others.length > 0 && !props.view?.sharedFrom && (
        <DropdownMenu
          button={{label: "Teammates' apps", size: 'sm'}}
          items={others.map(o => ({
            label: `${name(o.member)}: ${o.title}`,
            onClick: () => void window.crewsync.appShare.open(o.member).then(r => !r.ok && r.error && props.say(r.error)),
          }))}
        />
      )}
      {!share.mine && isOpen && <Button label="Share with my crew" size="sm" isDisabled={!props.canShare} onClick={() => setIsAsking(true)} />}
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking} width={480} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Share your running app?</Heading>
          <Text>
            Everyone in the room can open this app and use it as if they sat at your laptop: click, sign in and change its data. It stays on until you press Stop sharing, leave the room or close CrewSync.
          </Text>
          <Text type="code">{url ? new URL(url).origin : ''}</Text>
          <Text color="secondary">Only this one address is shared, through the room's relay. Env files, keys and the git folder are held back. Live updates and files over 8 MB don't work.</Text>
          <HStack gap={2}>
            <Button
              label="Share it"
              variant="primary"
              onClick={() => {
                setIsAsking(false);
                void window.crewsync.appShare.start(props.view?.title ?? '').then(r => !r.ok && r.error && props.say(r.error));
              }}
            />
            <Button label="Not now" variant="ghost" onClick={() => setIsAsking(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

/** While a teammate's app is on screen: whose it is, and that what you do there is real. */
export function AppShareNote({view, state}: {view: BrowserState | null; state: RoomState | null}) {
  if (!view?.sharedFrom) return null;
  const name = state?.members.find(m => m.id === view.sharedFrom)?.name ?? 'a teammate';
  return (
    <HStack gap={2} vAlign="center" paddingInline={3} paddingBlockEnd={2}>
      <StatusDot variant="success" label="Shared with you" />
      <Text type="supporting">{`This is ${name}'s app, running on their laptop. What you do here happens there.`}</Text>
      <Button label="Close it" size="sm" onClick={() => void window.crewsync.browser.close()} />
    </HStack>
  );
}
