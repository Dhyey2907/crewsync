// CrewSync main window: an IDE-style workspace.
// Activity bar | side panel (crew, notes, claims) | room tabs + terminals | details,
// with a status bar along the bottom. Built from the Astryx "ide" template.
import {useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {Layout, LayoutContent, LayoutPanel, LayoutFooter, Stack, StackItem, HStack, VStack} from '@astryxdesign/core/Layout';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import {Button} from '@astryxdesign/core/Button';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {List, ListItem} from '@astryxdesign/core/List';
import {Icon} from '@astryxdesign/core/Icon';
import {Avatar} from '@astryxdesign/core/Avatar';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import type {Member} from '@crewsync/shared';
import {Divider} from '@astryxdesign/core/Divider';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import {
  UserGroupIcon,
  FolderIcon,
  DocumentTextIcon,
  LockClosedIcon,
  ChatBubbleLeftRightIcon,
  Cog6ToothIcon,
  CommandLineIcon,
} from '@heroicons/react/24/outline';
import type {CrewsyncConfig} from '../electron/preload';
import {useRoom, type RoomStatus} from './useRoom';
import Terminal from './Terminal';
import NotesPanel from './NotesPanel';
import WatchTerminal from './WatchTerminal';
import {HandoffButton, HandoffInbox} from './Handoffs';
import {BackupNotices, ChatPanel, SplitWorkButton, usageText, useAutoWork, useOnlineNotices} from './Together';
import {InviteButton, JoinOrCreate, SharingPanel, WelcomeName} from './RoomAccess';
import {InviteRule, PersonMenu} from './Team';
import {Banner} from '@astryxdesign/core/Banner';
import {TermStore} from './useRoom';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {redactSecrets, TERM_CHUNK_LIMIT, type ClientMessage, type RoomState} from '@crewsync/shared';
import ClaimsPanel from './ClaimsPanel';
import FilesPanel, {IncomingNotice, useFiles} from './FilesPanel';

const styles: Record<string, CSSProperties> = {
  fill: {height: '100%'},
  sidePanel: {padding: 'var(--spacing-3)', minWidth: 0, height: '100%'},
  terminalPanel: {flexShrink: 0, overflow: 'hidden'},
  tabListPadding: {paddingTop: 'var(--spacing-2)', paddingInlineStart: 'var(--spacing-2)'},
  center: {overflow: 'auto', minHeight: 0},
};

type View = 'crew' | 'files' | 'notes' | 'claims' | 'chat' | 'sharing';

/** Batches your terminal output, hides secrets, and sends it to the room while sharing is on. */
function useTerminalSharing(isOn: boolean, send: (m: ClientMessage) => boolean) {
  const pending = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = useRef(isOn);
  on.current = isOn;
  return useCallback(
    (data: string) => {
      if (!on.current) return;
      pending.current += data;
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        let out = redactSecrets(pending.current);
        pending.current = '';
        while (out.length && on.current) {
          send({type: 'term', data: out.slice(0, TERM_CHUNK_LIMIT)});
          out = out.slice(TERM_CHUNK_LIMIT);
        }
      }, 120);
    },
    [send],
  );
}

function LiveFeed({state, myId}: {state: RoomState; myId: string | undefined}) {
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const recent = state.log.slice(-12).reverse();
  return (
    <VStack gap={2} padding={4}>
      <Text type="label" color="secondary">
        Live
      </Text>
      <List density="compact">
        {recent.map(l => (
          <ListItem
            key={l.id}
            startContent={<Avatar name={name(l.by)} size="xsm" tooltip={false} />}
            label={`${name(l.by)} ${l.by === myId ? l.text.replace(/\btheir\b/g, 'your') : l.text}`}
            endContent={
              <Text type="supporting" color="secondary">
                {new Date(l.at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})}
              </Text>
            }
          />
        ))}
      </List>
    </VStack>
  );
}

function WatchGrid({state, sharers, terms}: {state: RoomState | null; sharers: string[]; terms: TermStore}) {
  if (!sharers.length) {
    return (
      <EmptyState
        icon={<Icon icon={CommandLineIcon} size="lg" />}
        title="Nobody is sharing a terminal"
        description="When someone in the room starts their AI with sharing on, their terminal appears here live."
      />
    );
  }
  const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? id;
  return (
    <Grid columns={{minWidth: 420, max: 2, repeat: 'fit'}} gap={3} style={{padding: 'var(--spacing-3)', height: '100%'}}>
      {sharers.map(id => (
        <Card key={id} padding={2} minHeight={360}>
          <VStack gap={2} height="100%">
            <HStack gap={2} vAlign="center">
              <Avatar name={name(id)} size="sm" tooltip={false} />
              <Text weight="semibold">{name(id)}</Text>
              <Badge label="Watching" />
            </HStack>
            <WatchTerminal from={id} store={terms} />
          </VStack>
        </Card>
      ))}
    </Grid>
  );
}

function seen(m: Member, now: number) {
  if (m.online) return 'Online';
  const min = Math.round((now - m.lastSeen) / 60_000);
  return min < 1 ? 'Offline, just now' : min < 60 ? `Offline, ${min} min ago` : `Offline, ${Math.round(min / 60)} h ago`;
}

// Who is doing what: one row per person in the room.
function crewColumns(myId: string | undefined, now: number, host: string | undefined, menu: (m: Member) => ReactNode): TableColumn<Member>[] {
  return [
    {
      key: 'name',
      header: 'Person',
      renderCell: m => (
        <HStack gap={2} vAlign="center">
          <Avatar name={m.name} size="sm" tooltip={false} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={seen(m, now)} />} />
          <VStack gap={0}>
            <Text weight="semibold">{m.id === myId ? `${m.name} (you)` : m.name}</Text>
            {m.id === host && (
              <HStack>
                <Badge label="Host" variant="neutral" />
              </HStack>
            )}
            <Text type="supporting" color="secondary">
              {m.agent} · {seen(m, now)}
            </Text>
            {usageText(m) && (
              <Text type="supporting" color="secondary">
                {usageText(m)}
              </Text>
            )}
          </VStack>
        </HStack>
      ),
    },
    {key: 'task', header: 'Task', renderCell: m => <Text color={m.task ? 'primary' : 'secondary'}>{m.task ?? 'No task'}</Text>},
    {
      key: 'files',
      header: 'Files',
      renderCell: m =>
        m.files.length ? (
          <VStack gap={0.5}>
            {m.files.map(f => (
              <Text key={f} type="code">
                {f}
              </Text>
            ))}
          </VStack>
        ) : (
          <Text color="secondary">None</Text>
        ),
    },
    {key: 'actions', header: <VisuallyHidden>Actions</VisuallyHidden>, renderCell: m => menu(m)},
  ];
}

const statusText: Record<RoomStatus, string> = {
  'no-room': 'Not in a room',
  paused: 'Sharing paused',
  connecting: 'Connecting…',
  connected: 'Connected',
  offline: 'Relay unreachable, retrying',
};
const statusVariant: Record<RoomStatus, 'success' | 'warning' | 'error' | 'neutral'> = {
  'no-room': 'neutral',
  paused: 'neutral',
  connecting: 'warning',
  connected: 'success',
  offline: 'error',
};

export default function Workspace() {
  const [config, setConfig] = useState<CrewsyncConfig | null>(null);
  const [removedNote, setRemovedNote] = useState<string | null>(null);
  const {state, status, send, lastError, terms, sharers} = useRoom(config, byName => {
    setRemovedNote(`${byName} removed you from the room. To come back you need a new invite.`);
    void window.crewsync.config().then(setConfig);
  });
  const [shareTerminal, setShareTerminal] = useState(true);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!aiMessage) return;
    const t = setTimeout(() => setAiMessage(null), 6000);
    return () => clearTimeout(t);
  }, [aiMessage]);
  useOnlineNotices(state, config?.identity?.id);
  useAutoWork(state, config?.identity?.id, config?.room, status === 'connected', send, setAiMessage);
  const share = useTerminalSharing(shareTerminal && status === 'connected', send);
  const [view, setView] = useState<View>('crew');
  const [chatTo, setChatTo] = useState('');
  const [centerTab, setCenterTab] = useState('room');
  const [termTab, setTermTab] = useState('mine');

  const reload = useCallback(() => void window.crewsync.config().then(setConfig), []);
  const files = useFiles();
  const [previewOn, setPreviewOn] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    const off = window.crewsync.onPreviewUrl(setPreviewUrl);
    return () => {
      off();
    };
  }, []);
  // The preview terminal needs a moment to start its shell before the dev script can be typed in.
  useEffect(() => {
    if (!previewOn) return;
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      void window.crewsync.startPreview('preview').then(r => {
        if (r.ok || tries > 12 || r.error !== 'The preview terminal is not running') {
          clearInterval(t);
          setAiMessage(r.ok ? 'Starting the app…' : (r.error ?? 'Could not start the preview'));
          if (!r.ok) setPreviewOn(false);
        }
      });
    }, 500);
    return () => clearInterval(t);
  }, [previewOn]);
  useEffect(() => reload(), [reload]);

  const startPanel = useResizable({defaultSize: 280, minSize: 200, maxSize: 420, collapsible: true, collapsedSize: 0});
  const endPanel = useResizable({defaultSize: 300, minSize: 220, maxSize: 460, collapsible: true, collapsedSize: 0});
  const bottomPanel = useResizable({defaultSize: 280, minSize: 120, maxSize: Infinity, direction: 'vertical', collapsible: true, collapsedSize: 40});

  const me = config?.identity;
  const members = (state?.members ?? []).filter(m => !m.hasLeft);
  const online = members.filter(m => m.online).length;

  const activity: Array<{id: View; label: string; icon: typeof UserGroupIcon}> = [
    {id: 'crew', label: 'Crew', icon: UserGroupIcon},
    {id: 'files', label: 'Files', icon: FolderIcon},
    {id: 'notes', label: 'Notes', icon: DocumentTextIcon},
    {id: 'claims', label: 'Claims', icon: LockClosedIcon},
    {id: 'chat', label: 'Chat', icon: ChatBubbleLeftRightIcon},
  ];

  const side = (
    <VStack gap={3} style={styles.sidePanel}>
      <Text type="label" color="secondary">
        {activity.find(a => a.id === view)?.label}
      </Text>
      {view === 'crew' &&
        (members.length ? (
          <List density="compact">
            {members.map(m => (
              <ListItem
                key={m.id}
                startContent={<Avatar name={m.name} size="sm" tooltip={false} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={m.online ? 'online' : 'offline'} />} />}
                label={m.id === me?.id ? `${m.name} (you)` : m.name}
                description={m.task ?? `${m.agent} · no task yet`}
              />
            ))}
          </List>
        ) : (
          <Text color="secondary">Nobody here yet.</Text>
        ))}
      {view === 'files' && <FilesPanel view={files.view} refresh={files.refresh} state={state} inRoom={!!config?.room} onChanged={reload} />}
      {view === 'notes' && <NotesPanel state={state} canSend={status === 'connected'} send={send} lastError={lastError} />}
      {view === 'claims' && <ClaimsPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} />}
      {view === 'chat' && <ChatPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} lastError={lastError} to={chatTo} setTo={setChatTo} />}
      {view === 'sharing' && config && (
        <SharingPanel
          config={config}
          shareTerminal={shareTerminal}
          onShareTerminal={v => {
            setShareTerminal(v);
            if (!v) send({type: 'term_stop'});
          }}
          send={send}
          onChanged={reload}
        />
      )}
    </VStack>
  );

  if (config && !config.identity) return <WelcomeName onDone={reload} />;

  return (
    <Layout
      height="fill"
      footer={
        <LayoutFooter hasDivider padding={1}>
          <HStack gap={4} vAlign="center" paddingInline={2}>
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={statusVariant[status]} label={statusText[status]} />
              <Text type="supporting">{statusText[status]}</Text>
            </HStack>
            {config?.room && <Text type="supporting" color="secondary">Room {config.room.roomId}</Text>}
            <Text type="supporting" color="secondary">
              {online} online
            </Text>
            <StackItem size="fill" />
            <Text type="supporting" color="secondary">
              {config?.projectDir ?? ''}
            </Text>
          </HStack>
        </LayoutFooter>
      }
      content={
        <LayoutContent role="main" padding={0}>
          <VisuallyHidden as="h1">CrewSync</VisuallyHidden>
          <Layout
            height="fill"
            start={
              <>
                <VStack gap={1} padding={1.5} hAlign="center">
                  {activity.map(a => (
                    <Button
                      key={a.id}
                      label={a.label}
                      tooltip={a.label}
                      isIconOnly
                      variant={view === a.id && !startPanel.isCollapsed ? 'secondary' : 'ghost'}
                      icon={<Icon icon={a.icon} size="md" />}
                      onClick={() => setView(a.id)}
                    />
                  ))}
                  <StackItem size="fill" />
                  <Button
                    label="Sharing"
                    tooltip="Sharing"
                    isIconOnly
                    variant={view === 'sharing' && !startPanel.isCollapsed ? 'secondary' : 'ghost'}
                    icon={<Icon icon={Cog6ToothIcon} size="md" />}
                    onClick={() => setView('sharing')}
                  />
                </VStack>
                <Divider orientation="vertical" />
                {!startPanel.isCollapsed && (
                  <LayoutPanel width={startPanel.size} hasDivider={false} padding={0}>
                    {side}
                  </LayoutPanel>
                )}
                <ResizeHandle direction="horizontal" hasDivider isAlwaysVisible={false} resizable={startPanel.props} label="Resize side panel" />
              </>
            }
            content={
              <LayoutContent padding={0}>
                <Layout
                  height="fill"
                  content={
                    <LayoutContent padding={0}>
                      <Stack direction="vertical" style={styles.fill}>
                        <TabList value={centerTab} onChange={setCenterTab} size="sm" hasDivider style={styles.tabListPadding}>
                          <Tab label="Room" value="room" />
                          <Tab label="Terminals" value="terminals" endContent={sharers.length ? <Badge label={String(sharers.length)} /> : undefined} />
                        </TabList>
                        <StackItem size="fill" style={styles.center}>
                          {centerTab === 'terminals' ? (
                            <WatchGrid state={state} sharers={sharers} terms={terms} />
                          ) : status === 'no-room' && config ? (
                            <VStack gap={0}>
                              {removedNote && (
                                <VStack padding={4}>
                                  <Banner status="warning" title={removedNote} collapsible={false} />
                                </VStack>
                              )}
                              <JoinOrCreate
                                config={config}
                                onDone={() => {
                                  setRemovedNote(null);
                                  reload();
                                }}
                              />
                            </VStack>
                          ) : status === 'paused' ? (
                            <VStack padding={4}>
                              <Banner
                                status="info"
                                title="Sharing is paused for this project"
                                description="Nothing is sent and the room sees you as away. Your AI's CrewSync tools are off too."
                                collapsible={false}
                                endContent={<Button label="Resume sharing" size="sm" variant="primary" onClick={() => void window.crewsync.setSharing(true).then(reload)} />}
                              />
                            </VStack>
                          ) : state && members.length ? (
                            <VStack gap={0}>
                              <IncomingNotice view={files.view} state={state} onOpen={() => setView('files')} />
                              <BackupNotices state={state} myId={me?.id} />
                              {me && <HandoffInbox state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
                              {me && (
                                <HStack gap={2} paddingInline={4} paddingBlockStart={3}>
                                  <HandoffButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                                  <InviteButton isDisabled={status !== 'connected' || (!!state.hostOnlyInvites && state.host !== me.id)} />
                                  <SplitWorkButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                                </HStack>
                              )}
                              {me && (
                                <HStack paddingInline={4} paddingBlockStart={2}>
                                  <InviteRule state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                                </HStack>
                              )}
                              <Table<Member>
                                data={members}
                                columns={crewColumns(me?.id, Date.now(), state.host, m =>
                                  me ? (
                                    <PersonMenu
                                      member={m}
                                      state={state}
                                      myId={me.id}
                                      canSend={status === 'connected'}
                                      send={send}
                                      onMessage={id => {
                                        setChatTo(id);
                                        setView('chat');
                                      }}
                                    />
                                  ) : null,
                                )}
                                idKey="id"
                                density="balanced"
                                dividers="rows"
                                verticalAlign="top"
                              />
                              <LiveFeed state={state} myId={me?.id} />
                            </VStack>
                          ) : (
                            <EmptyState
                              icon={<Icon icon={CommandLineIcon} size="lg" />}
                              title={status === 'no-room' ? 'This project is not in a room yet' : `Room ${config?.room?.roomId ?? ''}`}
                              description={
                                status === 'no-room'
                                  ? 'Add .crewsync/room.json to the project folder to join a room. Invites arrive in milestone 6.'
                                  : 'Waiting for the room.'
                              }
                            />
                          )}
                        </StackItem>
                        <ResizeHandle direction="vertical" hasDivider isReversed isAlwaysVisible={false} resizable={bottomPanel.props} label="Resize terminal" />
                        {!bottomPanel.isCollapsed && (
                          <Stack direction="vertical" height={bottomPanel.size} style={styles.terminalPanel}>
                            <HStack gap={2} vAlign="center" paddingInlineEnd={3}>
                              <StackItem size="fill">
                                <TabList value={termTab} onChange={setTermTab} size="sm" hasDivider={false} style={styles.tabListPadding}>
                                  <Tab label={`${me?.name ?? 'You'} · terminal`} value="mine" />
                                  {previewOn && <Tab label={previewUrl ? `Preview · ${previewUrl}` : 'Preview'} value="preview" />}
                                </TabList>
                              </StackItem>
                              {aiMessage && <Text type="supporting" color="secondary">{aiMessage}</Text>}
                              <Badge
                                label={shareTerminal && status === 'connected' ? 'Room can watch' : 'Only you'}
                                variant={shareTerminal && status === 'connected' ? 'success' : 'neutral'}
                              />
                              <Button
                                label="Preview the app"
                                size="sm"
                                isDisabled={previewOn}
                                onClick={() => {
                                  setPreviewUrl(null);
                                  setPreviewOn(true);
                                  setTermTab('preview');
                                }}
                              />
                              {(config?.agents ?? []).filter(a => a.installed).map((a, i) => (
                                <Button
                                  key={a.id}
                                  label={`Start ${a.name}`}
                                  size="sm"
                                  variant={i === 0 ? 'primary' : 'secondary'}
                                  icon={<Icon icon={CommandLineIcon} size="sm" />}
                                  isDisabled={!config?.room}
                                  onClick={() =>
                                    void window.crewsync.startAi('mine', a.id).then(r => setAiMessage(r.ok ? `${a.name} started in your terminal` : (r.error ?? 'Could not start')))
                                  }
                                />
                              ))}
                            </HStack>
                            {config && <Terminal id="mine" onOutput={share} isHidden={termTab !== 'mine'} />}
                            {config && previewOn && <Terminal id="preview" isHidden={termTab !== 'preview'} />}
                          </Stack>
                        )}
                      </Stack>
                    </LayoutContent>
                  }
                  end={
                    <>
                      <ResizeHandle direction="horizontal" hasDivider isReversed isAlwaysVisible={false} resizable={endPanel.props} label="Resize details panel" />
                      {!endPanel.isCollapsed && (
                        <LayoutPanel width={endPanel.size} hasDivider={false} padding={4}>
                          <VStack gap={4}>
                            <Heading level={4} accessibilityLevel={2}>
                              Details
                            </Heading>
                            <MetadataList>
                              <MetadataListItem label="You">{me ? `${me.name} (${members.find(m => m.id === me.id)?.agent ?? me.agent})` : 'No identity yet'}</MetadataListItem>
                              <MetadataListItem label="Room">{config?.room?.roomId ?? 'None'}</MetadataListItem>
                              <MetadataListItem label="Relay">{config?.room?.relay ?? 'None'}</MetadataListItem>
                              <MetadataListItem label="Sharing">{config?.room ? (config.room.sharing === false ? 'Off' : 'On') : 'Off'}</MetadataListItem>
                              <MetadataListItem label="App">{config ? `Electron ${config.versions.electron}` : ''}</MetadataListItem>
                            </MetadataList>

                          </VStack>
                        </LayoutPanel>
                      )}
                    </>
                  }
                />
              </LayoutContent>
            }
          />
        </LayoutContent>
      }
    />
  );
}
