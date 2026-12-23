// Things about the app on this laptop rather than one room: updates, and invite links someone clicked.
import {useCallback, useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Switch} from '@astryxdesign/core/Switch';
import type {AppSettingsView, CrewsyncConfig} from '../electron/preload';
import type {UpdateState} from '../electron/updates';

function useUpdate(): UpdateState {
  const [view, setView] = useState<UpdateState>({state: 'idle'});
  useEffect(() => {
    void window.crewsync.updates.view().then(setView);
    const off = window.crewsync.updates.onChanged(setView);
    return () => {
      off();
    };
  }, []);
  return view;
}

/** Shows up in the top bar once a new version is downloaded. */
export function UpdateButton() {
  const update = useUpdate();
  const [isOpen, setIsOpen] = useState(false);
  if (update.state !== 'ready') return null;
  return (
    <>
      <Button label={`Update to ${update.version}`} size="sm" onClick={() => setIsOpen(true)} />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={440} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>{`CrewSync ${update.version} is ready`}</Heading>
          <Text>Updating closes CrewSync for a moment and opens it again. Your terminals close too, in every open project, so an AI that is working stops. You can also carry on: it installs when you quit CrewSync.</Text>
          <HStack gap={2}>
            <Button label="Restart and update" variant="primary" onClick={() => void window.crewsync.updates.install()} />
            <Button label="Later" variant="ghost" onClick={() => setIsOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

function updateLine(u: UpdateState): string {
  switch (u.state) {
    case 'checking':
      return 'Looking for a new version…';
    case 'downloading':
      return `Downloading ${u.version ?? 'the new version'}${u.percent ? ` (${u.percent}%)` : ''}…`;
    case 'ready':
      return `${u.version} is ready to install.`;
    case 'current':
      return 'You have the newest version.';
    case 'error':
      return `Couldn't check for a new version: ${u.error}`;
    default:
      return u.why ?? '';
  }
}

export function AppSettings() {
  const [s, setS] = useState<AppSettingsView | null>(null);
  const update = useUpdate();
  const load = useCallback(() => void window.crewsync.appSettings().then(setS), []);
  useEffect(load, [load]);
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        CrewSync on this laptop
      </Text>
      <Switch
        label="Update automatically"
        description="Downloads new versions in the background. They install when you quit CrewSync, or when you press Update."
        value={s.updates}
        onChange={v => void window.crewsync.setAppSettings({updates: v}).then(load)}
      />
      <VStack gap={1}>
        <Text type="supporting" color="secondary">
          {[`Version ${s.version}.`, s.installed ? updateLine(update) : 'Updates work in the installed app.'].filter(Boolean).join(' ')}
        </Text>
        {s.installed && (
          <HStack>
            <Button label="Check now" size="sm" isDisabled={['checking', 'downloading', 'ready', 'unsupported'].includes(update.state)} onClick={() => void window.crewsync.updates.check()} />
          </HStack>
        )}
      </VStack>
      <Switch
        label="Invite links"
        description="Invites come with a link, and links you click open here. CrewSync always asks before joining. Off: codes only."
        value={s.links}
        onChange={v => void window.crewsync.setAppSettings({links: v}).then(load)}
      />
    </VStack>
  );
}

/** Someone clicked an invite link: say what joining means, then ask. */
export function InviteLinkDialog({config, onJoined}: {config: CrewsyncConfig; onJoined: () => void}) {
  const [link, setLink] = useState<{code: string; relay: string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const show = (l: {code: string; relay: string} | null) => {
      setError(null);
      setLink(l);
    };
    void window.crewsync.link.pending().then(show);
    const off = window.crewsync.link.onLink(show);
    return () => {
      off();
    };
  }, []);
  // The dialog can pop up while someone is typing in their terminal: Join waits a second, so the Enter
  // meant for the terminal can't join a room.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setSettled(false);
    if (!link) return;
    const t = setTimeout(() => setSettled(true), 1000);
    return () => clearTimeout(t);
  }, [link]);
  const close = () => {
    window.crewsync.link.done();
    setLink(null);
  };
  const inRoom = !!config.room;
  const join = async () => {
    if (!link) return;
    setBusy(true);
    const r = await window.crewsync.joinRoom(link.relay, link.code);
    setBusy(false);
    if (!r.ok) return setError(r.error ?? 'Could not join');
    close();
    onJoined();
  };
  return (
    <Dialog isOpen={!!link} onOpenChange={o => !o && close()} width={500} padding={6}>
      {link && (
        <VStack gap={4}>
          <Heading level={3}>{inRoom ? 'This project is already in a room' : 'Join this room?'}</Heading>
          <Text>
            {inRoom
              ? 'Open the project folder you want to use with the invite, and CrewSync asks again there. To use this one, leave its room first.'
              : 'Your crew will see your name, your tasks and your terminal for this project. You can change that in Room settings, or leave at any time.'}
          </Text>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Project folder
            </Text>
            <Text type="code">{config.projectDir}</Text>
          </VStack>
          {!inRoom && link.relay !== config.defaultRelay && (
            <Text weight="semibold">{`This invite uses a different relay, ${link.relay}. Whoever runs it can read what the room shares. Join only if you trust the person who sent it.`}</Text>
          )}
          {error && <Text color="secondary">{error}</Text>}
          <HStack gap={2} wrap="wrap">
            {!inRoom && <Button label={busy ? 'Joining…' : 'Join room'} variant="primary" isDisabled={busy || !settled} onClick={() => void join()} />}
            <Button label="Use another folder…" variant={inRoom ? 'primary' : 'secondary'} isDisabled={busy} onClick={() => void window.crewsync.switchProject()} />
            <Button label="Not now" variant="ghost" onClick={close} />
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
}
