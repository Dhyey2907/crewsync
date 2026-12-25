// Getting into and out of a room: your name, create or join, invite codes,
// and the Sharing panel that says plainly what leaves this laptop.
import {FolderChoice} from './ProjectsPage';
import type {ProjectsPage} from '../electron/project-ipc';
import {useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Center} from '@astryxdesign/core/Center';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Switch} from '@astryxdesign/core/Switch';
import {Selector} from '@astryxdesign/core/Selector';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {normalizeInviteCode, isValidInviteCode, typedInviteCode, type ClientMessage} from '@crewsync/shared';
import type {CrewsyncConfig} from '../electron/preload';
import {QrCode} from './QrCode';
import {rememberTemplate, TemplatePicker} from './Kickoff';
import {aiAlertsOn, noticesOn, setAiAlertsOn, setNoticesOn} from './Together';

/** First run: the name people in your rooms will see. */
export function WelcomeName({onDone}: {onDone: () => void}) {
  const [page, setPage] = useState<ProjectsPage | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  useEffect(() => void window.crewsync.projects.page().then(setPage), []);
  const place = folder ?? page?.folder ?? page?.suggested;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const f = place && place !== page?.folder ? await window.crewsync.projects.setFolder(place) : {ok: true};
    if (!f.ok) return setError(f.error ?? 'That folder cannot be used');
    const r = await window.crewsync.setName(name);
    if (!r.ok) return setError(r.error ?? 'Could not save');
    await window.crewsync.laptop.set({tour: true}).catch(() => null); // someone new
    onDone();
  };
  return (
    <Center axis="both" padding={6} style={{height: '100%'}}>
      <Card padding={8} width={480}>
        <VStack gap={4}>
          <Heading level={2}>Welcome to CrewSync</Heading>
          <Text color="secondary">Pick the name your crew will see. It stays on this laptop until you join a room.</Text>
          <TextInput label="Your name" value={name} onChange={setName} onEnter={() => name.trim() && void save()} hasAutoFocus />
          {place && <FolderChoice folder={place} onPick={setFolder} description="Each project gets its own folder here. You can change this later." />}
          {error && <Text color="secondary">{error}</Text>}
          <HStack gap={2}>
            <Button label="Continue" variant="primary" isDisabled={!name.trim()} onClick={() => void save()} />
          </HStack>
        </VStack>
      </Card>
    </Center>
  );
}

/** Not in a room yet: create one, or join with a code someone sent you. */
export function JoinOrCreate({config, onDone}: {config: CrewsyncConfig; onDone: () => void}) {
  const [code, setCode] = useState('');
  const [relay, setRelay] = useState(config.defaultRelay);
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const normalized = normalizeInviteCode(code);
  const [template, setTemplate] = useState('');
  const [withFiles, setWithFiles] = useState(true);
  const run = async (kind: 'create' | 'join') => {
    setBusy(kind);
    setError(null);
    const r = kind === 'create' ? await window.crewsync.createRoom(relay, withFiles) : await window.crewsync.joinRoom(relay, normalized, withFiles);
    setBusy(null);
    if (r.ok && kind === 'create') await rememberTemplate(template);
    if (r.ok) onDone();
    else setError(r.error ?? 'Something went wrong');
  };
  return (
    <VStack gap={4} padding={6} maxWidth={820}>
      <VStack gap={1}>
        <Heading level={2}>This project isn't in a room yet</Heading>
        <Text color="secondary">Nothing from this project leaves your laptop until you create or join a room.</Text>
      </VStack>
      <Grid columns={{minWidth: 300, max: 2, repeat: 'fit'}} gap={4}>
        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={4}>Create a room</Heading>
            <Text color="secondary">A new private room for this project. Only people you invite can join.</Text>
            <TemplatePicker value={template} onChange={setTemplate} />
            <HStack gap={2}>
              <Button label={busy === 'create' ? 'Creating…' : 'Create a room'} variant="primary" isDisabled={!!busy} onClick={() => void run('create')} />
            </HStack>
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={4}>Join with a code</Heading>
            <TextInput label="Invite code" value={code} onChange={v => setCode(c => typedInviteCode(v, c))} placeholder="ABCD-EFG-HJK" onEnter={() => isValidInviteCode(normalized) && void run('join')} />
            <HStack gap={2}>
              <Button label={busy === 'join' ? 'Joining…' : 'Join'} variant="primary" isDisabled={!!busy || !isValidInviteCode(normalized)} onClick={() => void run('join')} />
            </HStack>
          </VStack>
        </Card>
      </Grid>
      <Switch
        label="Share files with the room"
        description="Files you save go to your crew and theirs come to you by themselves. You are only asked when you both changed the same file. Secrets and files in .gitignore are never sent."
        value={withFiles}
        onChange={setWithFiles}
      />
      {error && <Text color="secondary">{error}</Text>}
      <TextInput label="Relay address" description="The small server that passes messages between laptops." value={relay} onChange={setRelay} />
    </VStack>
  );
}

/** Make a one-time invite code for the room. */
export function InviteButton({isDisabled}: {isDisabled: boolean}) {
  const [invite, setInvite] = useState<{code: string; expiresAt: number; link?: string} | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const make = async () => {
    setError(null);
    setCopied(null);
    const r = await window.crewsync.makeInvite();
    if (r.ok && r.data) setInvite(r.data);
    else setError(r.error ?? 'Could not make a code');
  };
  return (
    <>
      <Button label="Invite" size="sm" variant="primary" isDisabled={isDisabled} onClick={() => void make()} />
      {error && <Text color="secondary">{error}</Text>}
      <Dialog isOpen={!!invite} onOpenChange={o => !o && setInvite(null)} width={440} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Invite someone</Heading>
          <Text color="secondary">
            {invite?.link
              ? 'Send them the link: it opens CrewSync, or shows where to get it. Or they type this code in CrewSync. No account needed.'
              : 'Send them this code. They open CrewSync, choose "Join with a code" and type it. No account needed.'}
          </Text>
          <Heading level={2}>{invite?.code ?? ''}</Heading>
          {invite?.link && (
            <>
              <QrCode text={invite.link} label="QR code of the invite link" />
              <Text type="supporting" color="secondary">
                Sitting next to you? They can scan this to open the link.
              </Text>
            </>
          )}
          <Text type="supporting" color="secondary">
            Works once, until {invite ? new Date(invite.expiresAt).toLocaleString() : ''}.
          </Text>
          <HStack gap={2}>
            {invite?.link && (
              <Button
                label={copied === 'link' ? 'Link copied' : 'Copy link'}
                variant="primary"
                onClick={() => {
                  void navigator.clipboard.writeText(invite.link!);
                  setCopied('link');
                }}
              />
            )}
            <Button
              label={copied === 'code' ? 'Copied' : 'Copy code'}
              variant={invite?.link ? 'secondary' : 'primary'}
              onClick={() => {
                if (invite) void navigator.clipboard.writeText(invite.code);
                setCopied('code');
              }}
            />
            <Button label="Done" onClick={() => setInvite(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}

/** What leaves this laptop, the switches that control it, and leaving the room. */
export function SharingPanel(props: {
  config: CrewsyncConfig;
  shareTerminal: boolean;
  onShareTerminal: (v: boolean) => void;
  send: (m: ClientMessage) => boolean;
  onChanged: () => void;
}) {
  const room = props.config.room;
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [notices, setNotices] = useState(noticesOn());
  const [alerts, setAlerts] = useState(aiAlertsOn());
  const sharing = !!room && room.sharing !== false;
  if (!room) return <Text color="secondary">This project isn't in a room, so nothing is shared.</Text>;
  return (
    <VStack gap={4}>
      <Switch
        label="Share this project with the room"
        description="Off pauses everything at once: you show as away and nothing is sent."
        value={sharing}
        onChange={v => void window.crewsync.setSharing(v).then(props.onChanged)}
      />
      <Switch
        label="Let the room watch my terminal"
        description="Live and read-only. What looks like a key or password is blanked out first, but a password with nothing naming it is not recognised."
        value={props.shareTerminal}
        isDisabled={!sharing}
        onChange={props.onShareTerminal}
      />
      <Switch
        label="Back up my AI chat to the room"
        description="After each answer, the last few turns of your AI chat (text only) are kept by the room, so your crew can carry on if your laptop dies. Off by default."
        value={!!room.aiBackup}
        isDisabled={!sharing}
        onChange={v => {
          if (!v) props.send({type: 'ai_backup_clear'});
          void window.crewsync.setAiBackup(v).then(props.onChanged);
        }}
      />
      <Switch
        label="Let teammates' AIs give my AI work"
        description="When someone (or their AI) hands you a task, CrewSync takes it over and types it into the AI in your CrewSync terminal, starting Claude Code if needed. When it's done, your AI reports back to them. At most 5 tasks an hour. Off by default."
        value={!!room.autoWork}
        isDisabled={!sharing}
        onChange={v => void window.crewsync.setAutoWork(v).then(props.onChanged)}
      />
      {sharing && (
        <Selector
          label="Daily limit for auto-work"
          description="Once your AI has used this much today, tasks and messages from teammates are not given to it."
          value={String(room.autoWorkLimit ?? 0)}
          onChange={v => void window.crewsync.setAutoWorkLimit(Number(v ?? 0)).then(props.onChanged)}
          options={[
            {value: '0', label: 'No limit'},
            {value: '1', label: '$1 a day'},
            {value: '3', label: '$3 a day'},
            {value: '5', label: '$5 a day'},
            {value: '10', label: '$10 a day'},
          ]}
        />
      )}
      <Switch
        label="Show my crew what my AI is doing"
        description="Thinking, what it edits or runs, and when it waits for you. Off: your card shows none of this."
        value={room.aiStatus !== false}
        isDisabled={!sharing}
        onChange={v => {
          if (!v) props.send({type: 'ai_state', state: 'off'});
          void window.crewsync.setAiStatus(v).then(props.onChanged);
        }}
      />
      <Switch
        label="Alert me when my AI needs me"
        description="A notice and a banner when your AI stops to ask your OK. Nothing is sent."
        value={alerts}
        onChange={v => {
          setAiAlertsOn(v);
          setAlerts(v);
        }}
      />
      <Switch
        label="Tell me when teammates go offline or come back"
        description="A notice on this laptop's desktop. Nothing is sent."
        value={notices}
        onChange={v => {
          setNoticesOn(v);
          setNotices(v);
        }}
      />
      <Divider />
      <Text type="label" color="secondary">
        Leaves your laptop while sharing is on
      </Text>
      <List density="compact">
        <ListItem label={<Text>Your name and which AI you use</Text>} />
        <ListItem label={<Text>Your task and the file names you work on</Text>} />
        <ListItem label={<Text>Notes, claims, handoffs, and board tasks with their steps</Text>} />
        <ListItem label={<Text>One line per edit or command your AI runs</Text>} />
        <ListItem label={<Text>Your terminal, if the switch above is on</Text>} />
        <ListItem label={<Text>Files you save, if file sharing is on (Files panel)</Text>} />
        <ListItem label={<Text>Room chat messages you write, and your reactions, pins and votes</Text>} />
        <ListItem label={<Text>Your photo and status, if you set them</Text>} />
        <ListItem label={<Text>Your Git branch name and how much is waiting, if you switch that on</Text>} />
        <ListItem label={<Text>How much your AI has used this session (cost and tokens)</Text>} />
        <ListItem label={<Text>The last few turns of your AI chat, if backups are on</Text>} />
        <ListItem label={<Text>Pictures you add to the chat, and marks you hand over from the Browser tab</Text>} />
        <ListItem label={<Text>Files you add to the chat, to the laptops of people who press Get it</Text>} />
        <ListItem label={<Text>Your running app, while you share it from the Browser tab</Text>} />
        <ListItem label={<Text>Where your cursor is in the Editor, if file sharing is on</Text>} />
        <ListItem label={<Text>Check results, package versions, reviews and bug snapshots, if you allow or send them (Project health)</Text>} />
        <ListItem label={<Text>Which lines you changed (never the code), names of functions and what they take, installed package versions and names of settings, for each warning you switch on (Project health)</Text>} />
        <ListItem label={<Text>Your unfinished files, to one friend, when you swap tasks or ask them to test your version</Text>} />
        <ListItem label={<Text>What your AI used per day, if the host keeps daily totals and you switch it on</Text>} />
        <ListItem label={<Text>Public chat and board news to Discord or Slack, if the host connects it. You see a line near the chat while it does</Text>} />
        <ListItem label={<Text>A code that proves to the relay that it is you. Your crew never sees it</Text>} />
        <ListItem label={<Text>Pipelines, questions, results and prompts you share, and your AI's answers if teammates may ask it</Text>} />
      </List>
      <Text type="label" color="secondary">
        Never sent
      </Text>
      <List density="compact">
        <ListItem label={<Text>The contents of your files, unless you turn on file sharing or send them to a friend yourself</Text>} description={<Text type="supporting" color="secondary">In the Files panel. Even then: never .env or key files, anything in .gitignore, or files that look like they contain a key</Text>} />
        <ListItem label={<Text>.env files and anything in .gitignore</Text>} />
        <ListItem label={<Text>Your AI account or sign-in</Text>} />
        <ListItem label={<Text>Your chat with your AI</Text>} description={<Text type="supporting" color="secondary">Except what shows in your terminal while terminal sharing is on, and the last few turns if backups are on</Text>} />
      </List>
      <Divider />
      <HStack gap={2}>
        <Button label="Leave room" variant="destructive" size="sm" onClick={() => setIsConfirmOpen(true)} />
      </HStack>
      <Dialog isOpen={isConfirmOpen} onOpenChange={setIsConfirmOpen} width={420} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Leave this room?</Heading>
          <Text color="secondary">
            Sharing stops at once. Your claims are released, open handoffs are closed, and your AI disconnects. Your files stay
            on your laptop. To come back you need a new invite.
          </Text>
          <HStack gap={2}>
            <Button
              label="Leave"
              variant="destructive"
              onClick={() => {
                props.send({type: 'leave'});
                void window.crewsync.leaveRoom().then(() => {
                  setIsConfirmOpen(false);
                  props.onChanged();
                });
              }}
            />
            <Button label="Stay" onClick={() => setIsConfirmOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
