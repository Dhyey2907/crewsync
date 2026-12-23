// CrewSync main window: an IDE-style workspace.
// Activity bar | side panel (crew, notes, claims) | room tabs + terminals | details,
// with a status bar along the bottom. Built from the Astryx "ide" template.
import {useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {Layout, LayoutContent, LayoutPanel, LayoutFooter, LayoutHeader, Stack, StackItem, HStack, VStack} from '@astryxdesign/core/Layout';
import {AvatarGroup} from '@astryxdesign/core/AvatarGroup';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import {Button} from '@astryxdesign/core/Button';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {List, ListItem} from '@astryxdesign/core/List';
import {Icon} from '@astryxdesign/core/Icon';
import {ArrowsRightLeftIcon, ChevronDownIcon, ChevronUpIcon} from '@heroicons/react/24/outline';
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
import {aiLine, autoNextOn, BackupNotices, ChatPanel, setAutoNextOn, SplitWorkButton, usageText, useAiWaiting, useAutoNext, useAutoWork, useOnlineNotices, useSpendToday} from './Together';
import {InviteButton, JoinOrCreate, SharingPanel, WelcomeName} from './RoomAccess';
import {InviteRule, PersonMenu} from './Team';
import {Banner} from '@astryxdesign/core/Banner';
import {TermStore} from './useRoom';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {clashes, TERM_CHUNK_LIMIT, type ClientMessage, type RoomState} from '@crewsync/shared';
import BoardPanel from './BoardPanel';
import {AppSettings, InviteLinkDialog, UpdateButton} from './AppExtras';
import {Switch} from '@astryxdesign/core/Switch';
import {LookSettings, useLaptopSettings} from './Look';
import type {Terminal as XTerm} from '@xterm/xterm';
import {SharedScreen} from './sharedScreen';
import {CloseDialog, TraySettings, useSummary} from './Mini';
import {ProjectMenu, ProjectSettings, useProjects} from './Projects';
import EditorPane, {EditorSettings, useOpenFiles} from './EditorPane';
import {PairAsk, PairBar, PairRequest, PairSettings, PairTerminal, usePair} from './PairMode';
import {ReplayAsks, ReplayKeepers, ReplayPanel, ReplaySettings, useCrewNow, useReplayView} from './Replay';
import ClaimsPanel from './ClaimsPanel';
import ProjectPanel from './ProjectPanel';
import FilesPanel, {IncomingNotice, useFiles} from './FilesPanel';

const styles: Record<string, CSSProperties> = {
  fill: {height: '100%'},
  sidePanel: {padding: 'var(--spacing-3)', minWidth: 0, height: '100%'},
  terminalPanel: {flexShrink: 0, overflow: 'hidden'},
  tabListPadding: {paddingTop: 'var(--spacing-2)', paddingInlineStart: 'var(--spacing-2)'},
  center: {overflow: 'auto', minHeight: 0},
  sideScroll: {overflow: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column'},
};

type View = 'project' | 'files' | 'notes' | 'claims' | 'chat' | 'sharing';

/** While sharing is on, sends what changed on your terminal's screen to the room, with secrets covered. */
function useTerminalSharing(isOn: boolean, send: (m: ClientMessage) => boolean) {
  const term = useRef<XTerm | null>(null);
  const screen = useRef<SharedScreen | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = useRef(isOn);
  on.current = isOn;
  // What was on the screen before sharing began stays private.
  useEffect(() => {
    screen.current = isOn && term.current ? new SharedScreen(term.current, TERM_CHUNK_LIMIT, true) : null;
  }, [isOn]);
  return useCallback(
    (from: XTerm) => {
      term.current = from;
      if (!on.current) return;
      if (screen.current?.term !== from) screen.current = new SharedScreen(from, TERM_CHUNK_LIMIT, false);
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        if (!on.current || !screen.current) return;
        for (const data of screen.current.update()) send({type: 'term', data});
      }, 120);
    },
    [send],
  );
}

function LiveFeed({state, myId}: {state: RoomState; myId: string | undefined}) {
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const recent = state.log.slice(-10).reverse();
  return (
    <VStack gap={2} paddingInline={4} paddingBlock={4}>
      <Heading level={3} accessibilityLevel={2}>
        What's happening
      </Heading>
      <List density="compact">
        {recent.map(l => (
          <ListItem
            key={l.id}
            startContent={<Avatar name={name(l.by)} size="xsm" tooltip={false} />}
            label={`${name(l.by)} ${l.by === myId ? l.text.replace(/\btheir\b/g, 'your') : l.text}`}
            endContent={
              <Text type="supporting" color="secondary">
                {new Date(l.at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
              </Text>
            }
          />
        ))}
      </List>
    </VStack>
  );
}

function WatchGrid({state, sharers, terms, pair}: {state: RoomState | null; sharers: string[]; terms: TermStore; pair: ReturnType<typeof usePair>}) {
  const typesIn = pair.mine?.state === 'on' ? pair.mine.id : null;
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
              <Text type="supporting" color="secondary">
                {id === typesIn ? 'live, you can type here' : 'live, read-only'}
              </Text>
              <StackItem size="fill" />
              <PairAsk id={id} name={name(id)} view={pair} />
            </HStack>
            {id === typesIn ? <PairTerminal from={id} store={terms} /> : <WatchTerminal from={id} store={terms} />}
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
/** The newest thing this person did in the last ten minutes, for the "now" line on their card. */
function latestDoing(state: RoomState, id: string, now: number) {
  const l = [...state.log].reverse().find(x => x.by === id && now - x.at < 10 * 60_000 && !/joined|went offline|invite/.test(x.text));
  if (!l) return null;
  const min = Math.round((now - l.at) / 60_000);
  return `${l.text.replace(/^their /, '')} · ${min < 1 ? 'just now' : `${min} min ago`}`;
}

function CrewCards(props: {state: RoomState; members: Member[]; myId: string | undefined; menu: (m: Member) => ReactNode}) {
  const now = Date.now();
  return (
    <Grid columns={{minWidth: 300, repeat: 'fill'}} gap={3}>
      {props.members.map(m => {
        const ai = aiLine(m, now);
        // Someone else near the files you are on: the same file, or the same folder.
        const myFiles = props.myId ? [...(props.state.members.find(x => x.id === props.myId)?.files ?? []), ...props.state.claims.filter(c => c.owner === props.myId).map(c => c.path)] : [];
        const clash = m.id !== props.myId && props.myId ? clashes(props.state, props.myId, myFiles).filter(c => c.who === m.id) : [];
        const doing = !ai && m.online ? latestDoing(props.state, m.id, now) : null;
        return (
          <Card key={m.id} variant={colorFor(m.id)} padding={4}>
            <VStack gap={3}>
              <HStack gap={3} vAlign="center">
                <Avatar name={m.name} size="lg" tooltip={false} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={seen(m, now)} />} />
                <VStack gap={0.5}>
                  <Text weight="semibold">{m.id === props.myId ? `${m.name} (you)` : m.name}</Text>
                  <Text type="supporting" color="secondary">
                    {[m.id === props.state.host ? 'Host' : null, m.role ?? null, agentName(m.agent), seen(m, now)].filter(Boolean).join(' · ')}
                  </Text>
                </VStack>
                <StackItem size="fill" />
                {props.menu(m)}
              </HStack>
              <VStack gap={1}>
                <Text type="label" color="secondary">
                  Working on
                </Text>
                <Text weight={m.task ? 'semibold' : undefined} color={m.task ? 'primary' : 'secondary'}>
                  {m.task ?? 'Nothing right now'}
                </Text>
                {m.files.length > 0 && (
                  <Text type="code" color="secondary">
                    {m.files.join('  ')}
                  </Text>
                )}
              </VStack>
              {clash.length > 0 && (
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="warning" label="Clash" />
                  <Text type="supporting" weight="semibold">
                    {clash[0].same === 'file' ? `Also on ${clash[0].path}, like you` : `Working near you, in ${clash[0].path.slice(0, clash[0].path.lastIndexOf('/'))}`}
                  </Text>
                </HStack>
              )}
              {(ai || doing || usageText(m)) && (
                <VStack gap={0.5}>
                  {ai && (
                    <HStack gap={1.5} vAlign="center">
                      <StatusDot variant={ai.tone} label={ai.text} />
                      <Text type="supporting" weight={ai.tone === 'warning' ? 'semibold' : undefined}>
                        {ai.text}
                      </Text>
                    </HStack>
                  )}
                  {doing && <Text type="supporting">{doing}</Text>}
                  {usageText(m) && (
                    <Text type="supporting" color="secondary">
                      {usageText(m)}
                    </Text>
                  )}
                </VStack>
              )}
            </VStack>
          </Card>
        );
      })}
    </Grid>
  );
}

const agentName = (a: string) => (a === 'claude-code' ? 'Claude Code' : a === 'gemini-cli' ? 'Gemini CLI' : a);
const COLORS = ['purple', 'blue', 'teal', 'green', 'orange', 'pink'] as const;
/** Each teammate keeps the same colour everywhere. */
function colorFor(id: string): (typeof COLORS)[number] {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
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
  const share = useTerminalSharing(shareTerminal && status === 'connected', send);
  const [view, setView] = useState<View>('chat');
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

  const startPanel = useResizable({defaultSize: 340, minSize: 260, maxSize: 420, collapsible: true, collapsedSize: 0});
  const bottomPanel = useResizable({defaultSize: 300, minSize: 120, maxSize: Infinity, direction: 'vertical', collapsible: true, collapsedSize: 40, defaultIsCollapsed: true});
  // A task a teammate's AI hands over is typed into your terminal, so open it to show your AI starting.
  const autoSay = useCallback((text: string) => {
    setAiMessage(text);
    bottomPanel.expand();
  }, [bottomPanel]);
  const projects = useProjects();
  const openFiles = useOpenFiles();
  const editorOn = !!useLaptopSettings()[0]?.editor;
  const spentHere = useSpendToday(state, config?.identity?.id);
  const spentToday = spentHere + projects.spentElsewhere; // the daily limit is for the person, not per project
  useAutoWork(state, config?.identity?.id, config?.room, status === 'connected', send, autoSay, spentToday);
  const aiWaiting = useAiWaiting(state, config?.identity?.id, autoSay);
  const [autoNext, setAutoNext] = useState(false);
  useEffect(() => setAutoNext(config?.room ? autoNextOn(config.room.roomId) : false), [config?.room?.roomId]);
  useAutoNext(state, config?.identity?.id, config?.room, autoNext, status === 'connected', send, autoSay, spentToday);

  const me = config?.identity;
  const members = (state?.members ?? []).filter(m => !m.hasLeft);
  const online = members.filter(m => m.online).length;
  const projectName = (config?.projectDir ?? '').split(/[\\/]/).filter(Boolean).pop() ?? 'Project';
  useCrewNow(state, me?.id, status, terms);
  const replay = useReplayView();
  const pair = usePair();
  // They would type blind, and I'd have no reason to look: no shared terminal, no typing.
  const canPair = shareTerminal && status === 'connected';
  useEffect(() => {
    if (!canPair && pair.guest) window.crewsync.pair.stop();
  }, [canPair, pair.guest]);
  useSummary(state, me?.id, config ? projectName : '', aiWaiting, spentHere, pair.guest?.name ?? null);

  const activity: Array<{id: View; label: string; icon: typeof UserGroupIcon}> = [
    {id: 'chat', label: 'Chat', icon: ChatBubbleLeftRightIcon},
    {id: 'notes', label: 'Notes', icon: DocumentTextIcon},
    {id: 'project', label: 'Project files', icon: FolderIcon},
    {id: 'files', label: 'File sharing', icon: ArrowsRightLeftIcon},
    {id: 'claims', label: 'Claims', icon: LockClosedIcon},
  ];

  const viewTitle = view === 'sharing' ? 'Sharing and settings' : activity.find(a => a.id === view)?.label;
  const side = (
    <VStack gap={4} style={styles.sidePanel}>
      <Heading level={4} accessibilityLevel={2}>
        {viewTitle}
      </Heading>
      <StackItem size="fill" style={styles.sideScroll}>
        {view === 'project' && (
          <ProjectPanel
            state={state}
            myId={me?.id}
            onOpen={
              editorOn
                ? path => {
                    openFiles.open(path);
                    setCenterTab('editor');
                  }
                : undefined
            }
          />
        )}
        {view === 'files' && <FilesPanel view={files.view} refresh={files.refresh} state={state} inRoom={!!config?.room} onChanged={reload} />}
        {view === 'notes' && <NotesPanel state={state} canSend={status === 'connected'} send={send} lastError={lastError} />}
        {view === 'claims' && <ClaimsPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} />}
        {view === 'chat' && <ChatPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} lastError={lastError} to={chatTo} setTo={setChatTo} />}
        {view === 'sharing' && config && (
          <VStack gap={6}>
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
            <LookSettings />
            <TraySettings />
            <ReplaySettings />
            <ProjectSettings />
            <EditorSettings />
            <PairSettings />
            <AppSettings />
            <VStack gap={2}>
              <Text type="label" color="secondary">
                About this room
              </Text>
              <MetadataList>
                <MetadataListItem label="Room">{config.room?.roomId ?? 'None'}</MetadataListItem>
                <MetadataListItem label="Relay">{config.room?.relay ?? 'None'}</MetadataListItem>
                <MetadataListItem label="Project">{config.projectDir}</MetadataListItem>
                <MetadataListItem label="App">{`Electron ${config.versions.electron}`}</MetadataListItem>
              </MetadataList>
            </VStack>
          </VStack>
        )}
      </StackItem>
    </VStack>
  );

  if (config && !config.identity) return <WelcomeName onDone={reload} />;

  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader hasDivider padding={2} label="Room">
          <HStack gap={3} vAlign="center" paddingInline={2}>
            <Text weight="semibold">CrewSync</Text>
            <Divider orientation="vertical" />
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={statusVariant[status]} label={statusText[status]} />
              <ProjectMenu name={projectName} projects={projects} />
              {!config?.room && (
                <Text type="supporting" color="secondary">
                  Not in a room
                </Text>
              )}
              {config?.room && (
                <Text type="supporting" color="secondary">
                  {online} of {members.length} online
                </Text>
              )}
            </HStack>
            {members.length > 0 && (
              <AvatarGroup size="sm">
                {members.map(m => (
                  <Avatar key={m.id} name={m.name} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={m.online ? 'online' : 'offline'} />} />
                ))}
              </AvatarGroup>
            )}
            <StackItem size="fill" />
            <UpdateButton />
            <CloseDialog />
            <PairRequest view={pair} />
            {state && me && members.length > 0 && (
              <HStack gap={2} vAlign="center">
                <SplitWorkButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                <HandoffButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                <InviteButton isDisabled={status !== 'connected' || (!!state.hostOnlyInvites && state.host !== me.id)} />
              </HStack>
            )}
          </HStack>
        </LayoutHeader>
      }
      footer={
        <LayoutFooter hasDivider padding={1}>
          {config && <InviteLinkDialog config={config} onJoined={reload} />}
          <HStack gap={4} vAlign="center" paddingInline={2}>
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={statusVariant[status]} label={statusText[status]} />
              <Text type="supporting">{statusText[status]}</Text>
            </HStack>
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
                        <TabList value={centerTab === 'editor' && !openFiles.files.length ? 'room' : centerTab} onChange={setCenterTab} size="sm" hasDivider style={styles.tabListPadding}>
                          <Tab label="Room" value="room" />
                          <Tab
                            label="Board"
                            value="board"
                            endContent={(() => {
                              const n = (state?.board ?? []).filter(t => t.status === 'todo').length;
                              return n ? <Badge label={String(n)} /> : undefined;
                            })()}
                          />
                          <Tab label="Terminals" value="terminals" endContent={sharers.length ? <Badge label={String(sharers.length)} /> : undefined} />
                          {editorOn && openFiles.files.length > 0 && <Tab label="Editor" value="editor" />}
                        </TabList>
                        <PairBar view={pair} onShow={() => setCenterTab('terminals')} />
                        {editorOn && openFiles.files.length > 0 && (
                          <StackItem size="fill" style={{minHeight: 0, display: centerTab === 'editor' ? undefined : 'none'}}>
                            <EditorPane
                              open={openFiles}
                              isHidden={centerTab !== 'editor'}
                              state={state}
                              myId={me?.id}
                              canSend={status === 'connected'}
                              filesShared={config?.room?.files === true}
                              send={send}
                              colorOf={id => `var(--color-icon-${colorFor(id)})`}
                            />
                          </StackItem>
                        )}
                        <StackItem size="fill" style={{...styles.center, ...(centerTab === 'editor' && editorOn && openFiles.files.length > 0 ? {display: 'none'} : {})}}>
                          {centerTab === 'terminals' ? (
                            <VStack gap={0}>
                              <WatchGrid state={state} sharers={sharers} terms={terms} pair={pair} />
                              <ReplayPanel view={replay} inRoom={!!config?.room} />
                            </VStack>
                          ) : centerTab === 'board' && state && me && status !== 'no-room' ? (
                            <VStack gap={0}>
                              {config?.room && (
                                <HStack paddingInline={4} paddingBlockStart={4}>
                                  <Switch
                                    label="Keep my AI on board tasks"
                                    description="When your AI is free, it takes the next task that suits your role and starts on it. At most 5 an hour, within your daily limit."
                                    value={autoNext}
                                    onChange={v => {
                                      setAutoNextOn(config.room!.roomId, v);
                                      setAutoNext(v);
                                    }}
                                  />
                                </HStack>
                              )}
                              <BoardPanel state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                            </VStack>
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
                              <ReplayAsks view={replay} />
                              {aiWaiting && (
                                <VStack paddingInline={4} paddingBlockStart={4}>
                                  <Banner
                                    status="warning"
                                    title="Your AI is waiting for your OK"
                                    description={aiWaiting}
                                    collapsible={false}
                                    endContent={<Button label="Show terminal" size="sm" variant="primary" onClick={() => bottomPanel.expand()} />}
                                  />
                                </VStack>
                              )}
                              {me && <HandoffInbox state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
                              <VStack gap={2} paddingInline={4} paddingBlockStart={4}>
                                <HStack gap={3} vAlign="center">
                                  <Heading level={3} accessibilityLevel={2}>
                                    Your crew
                                  </Heading>
                                  <StackItem size="fill" />
                                  {me && <InviteRule state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
                                </HStack>
                                <CrewCards
                                  state={state}
                                  members={members}
                                  myId={me?.id}
                                  menu={m =>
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
                                    ) : null
                                  }
                                />
                              </VStack>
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
                        {!bottomPanel.isCollapsed && (
                          <ResizeHandle direction="vertical" hasDivider isReversed isAlwaysVisible={false} resizable={bottomPanel.props} label="Resize terminal" />
                        )}
                        {bottomPanel.isCollapsed && <Divider />}
                        <Stack direction="vertical" height={bottomPanel.isCollapsed ? undefined : bottomPanel.size} style={styles.terminalPanel}>
                            <HStack gap={2} vAlign="center" paddingInlineEnd={3} paddingInlineStart={2}>
                              <Button
                                label={bottomPanel.isCollapsed ? 'Show terminal' : 'Hide terminal'}
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                icon={<Icon icon={bottomPanel.isCollapsed ? ChevronUpIcon : ChevronDownIcon} size="sm" />}
                                onClick={() => (bottomPanel.isCollapsed ? bottomPanel.expand() : bottomPanel.collapse())}
                              />
                              <StackItem size="fill">
                                <TabList value={termTab} onChange={setTermTab} size="sm" hasDivider={false} style={styles.tabListPadding}>
                                  <Tab label={`${me?.name ?? 'You'} · terminal`} value="mine" />
                                  {previewOn && <Tab label={previewUrl ? `Preview · ${previewUrl}` : 'Preview'} value="preview" />}
                                </TabList>
                              </StackItem>
                              {aiMessage && <Text type="supporting" color="secondary">{aiMessage}</Text>}
                              <HStack gap={1.5} vAlign="center">
                                <StatusDot variant={shareTerminal && status === 'connected' ? 'success' : 'neutral'} label="" />
                                <Text type="supporting" color="secondary">
                                  {shareTerminal && status === 'connected' ? 'Your crew can watch' : 'Only you can see this'}
                                </Text>
                                <ReplayKeepers view={replay} />
                              </HStack>
                              {(() => {
                                const installed = (config?.agents ?? []).filter(a => a.installed);
                                const start = (a: {id: string; name: string}) => {
                                  bottomPanel.expand();
                                  void window.crewsync.startAi('mine', a.id).then(r => setAiMessage(r.ok ? `${a.name} started in your terminal` : (r.error ?? 'Could not start')));
                                };
                                const more = [
                                  ...installed.slice(1).map(a => ({label: `Start ${a.name}`, isDisabled: !config?.room, onClick: () => start(a)})),
                                  {
                                    label: 'Preview the app',
                                    isDisabled: previewOn,
                                    onClick: () => {
                                      bottomPanel.expand();
                                      setPreviewUrl(null);
                                      setPreviewOn(true);
                                      setTermTab('preview');
                                    },
                                  },
                                ];
                                return (
                                  <>
                                    {installed[0] && (
                                      <Button
                                        label={`Start ${installed[0].name}`}
                                        size="sm"
                                        variant="primary"
                                        icon={<Icon icon={CommandLineIcon} size="sm" />}
                                        isDisabled={!config?.room}
                                        onClick={() => start(installed[0])}
                                      />
                                    )}
                                    <MoreMenu label="More terminal actions" size="sm" items={more} alignment="end" />
                                  </>
                                );
                              })()}
                            </HStack>
                            {config && <Terminal id="mine" onOutput={share} isHidden={bottomPanel.isCollapsed || termTab !== 'mine'} />}
                            {config && previewOn && <Terminal id="preview" isHidden={bottomPanel.isCollapsed || termTab !== 'preview'} />}
                        </Stack>
                      </Stack>
                    </LayoutContent>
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
