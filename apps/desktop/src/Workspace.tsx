// CrewSync main window: an IDE-style workspace.
// Activity bar | side panel (crew, notes, claims) | room tabs + terminals | details,
// with a status bar along the bottom. Built from the Astryx "ide" template.
import {AiMessageAsk, AiMessageSettings, useAiMessages} from './AiMessages';
import {SavingSettings} from './History';
import ProjectsPage from './ProjectsPage';
import {TerminalSettings, useTerminals} from './Terminals';
import {useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {Layout, LayoutContent, LayoutPanel, LayoutFooter, LayoutHeader, Stack, StackItem, HStack, VStack} from '@astryxdesign/core/Layout';
import {AvatarGroup} from '@astryxdesign/core/AvatarGroup';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import {Button} from '@astryxdesign/core/Button';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {List, ListItem} from '@astryxdesign/core/List';
import {Icon} from '@astryxdesign/core/Icon';
import {SignalIcon, ArrowsRightLeftIcon, BeakerIcon, MapIcon, PencilIcon, ChevronDownIcon, ChevronUpIcon} from '@heroicons/react/24/outline';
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
  ShieldCheckIcon,
  ClockIcon,
  ChatBubbleLeftRightIcon,
  AdjustmentsHorizontalIcon, PlusIcon,
  Cog6ToothIcon,
  CommandLineIcon,
  ChartBarIcon, GlobeAltIcon, HeartIcon, PuzzlePieceIcon, SparklesIcon, ViewColumnsIcon, WindowIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import type {CrewsyncConfig} from '../electron/preload';
import {useRoom, type RoomStatus} from './useRoom';
import Terminal from './Terminal';
import NotesPanel from './NotesPanel';
import WatchGrid from './WatchGrid';
import {HandoffButton, HandoffInbox} from './Handoffs';
import {aiLine, autoNextOn, BackupNotices, ChatPanel, setAutoNextOn, setTakesSmall, takesSmall, SplitWorkButton, autoWorkPrompt, usageText, useAiWaiting, useAutoNext, useAutoWork, useOnlineNotices, useSpendToday} from './Together';
import {InviteButton, JoinOrCreate, SharingPanel, WelcomeName} from './RoomAccess';
import {InviteRule, PersonMenu} from './Team';
import {AheadNotices, TryAsks} from './ahead/Ahead';
import {SwapNotices} from './ahead/Swap';
import {useAhead} from './ahead/useAhead';
import {CaptureSettings, useCaptures} from './Capture';
import {Banner} from '@astryxdesign/core/Banner';
import {TermStore} from './useRoom';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {clashes, systemName, TERM_CHUNK_LIMIT, type ClientMessage, type RoomState} from '@crewsync/shared';
import BoardPanel, {SmallFixes} from './BoardPanel';
import {PlanNotices, RaceNotice, usePlanAnswers, useWatches} from './Plans';
import {PhoneSettings} from './PhoneSettings';
import {BridgeSettings, useBridge} from './BridgeSettings';
import ChatSettings from './ChatSettings';
import {AwakeSign, CareSettings, QuietSettings, WhatsNew} from './Care';
import FinishRoom from './FinishRoom';
import {LayoutSettings} from './Look';
import SettingsSection, {SettingsMatch, SettingsSearch} from './SettingsSection';
import {useMentionNotices} from './Mentions';
import {useJump, useShown} from './jump';
import RoomSearch from './RoomSearch';
import {useServers} from './Servers';
import {SetupSection} from './Setup';
import {ConnectionDialog} from './Connection';
import {askQuote} from './quote';
import {DevServerSettings, useDevServer} from './DevServer';
import {starterPrompt} from './starterPrompt';
import Tour, {TourSettings} from './Tour';
import {useCrewPhotos} from './photos';
import {CrewAvatar, StatusLine} from './Profile';
import {KickoffButton, PendingTemplate} from './Kickoff';
import {GoalCard, MilestoneBanner} from './Goal';
import ProgressPanel, {TrackingSettings} from './ProgressPanel';
import {AppSettings, InviteLinkDialog, UpdateButton} from './AppExtras';
import BrowserPanel, {browserOn, BrowserSettings} from './BrowserPanel';
import {AppShareSign} from './AppShare';
import {PictureSettings} from './Pictures';
import TeamworkPanel, {hasTeamwork} from './Teamwork';
import TeamworkSettings, {isOn} from './TeamworkSettings';
import {CatchUpCard, LeavingCards, useAway} from './CatchUp';
import {useExpertAnswers, useSideSpend} from './AskExpert';
import {boardPrompt, StartTaskDialog, useCosts, type ToStart} from './StartTask';
import {Switch} from '@astryxdesign/core/Switch';
import {LookSettings, shownLayout, useLaptopSettings} from './Look';
import {AiExtraSettings, AppToolSettings, SeeSettings, TogetherSettings} from './ExtraSettings';
import ExplorePage from './Explore';
import {useShelf} from './Shelf';
import DrawingPage, {useDrawingPicture} from './Drawing';
import {PublicLinkSign} from './RunningApp';
import {CallBar, CallButton, useCall} from './CallBar';
import PracticePanel from './PracticePanel';
import {LendAndStuckNotices} from './Lend';
import MessageBox, {MessageBoxSettings} from './MessageBox';
import Sidebar, {type NavRow} from './Sidebar';
import type {Terminal as XTerm} from '@xterm/xterm';
import {SharedScreen} from './sharedScreen';
import {CloseDialog, TraySettings, useSummary} from './Mini';
import {ProjectMenu, ProjectSettings, useProjects} from './Projects';
import EditorPane, {EditorSettings, useOpenFiles} from './EditorPane';
import {PairBar, PairRequest, PairSettings, usePair} from './PairMode';
import {ReplayAsks, ReplayKeepers, ReplayPanel, ReplaySettings, useCrewNow, useReplayView} from './Replay';
import ClaimsPanel from './ClaimsPanel';
import ProjectPanel from './ProjectPanel';
import FilesPanel, {HeldNotice, IncomingNotice, useFiles} from './FilesPanel';
import {CodeBracketIcon} from '@heroicons/react/24/outline';
import GitPanel, {GitOnCard, GitSwitches} from './GitPanel';
import {useGitShare} from './gitHooks';
import RulesPanel from './Guardrails';
import LookBackPanel from './LookBack';
import GuardrailNotices from './GuardrailNotices';
import {useGuard} from './useGuard';
import {useQuality} from './quality/useQuality';
import HealthTab, {QualityNotices} from './quality/HealthTab';

const styles: Record<string, CSSProperties> = {
  fill: {height: '100%'},
  sidePanel: {padding: 'var(--spacing-3)', minWidth: 0, height: '100%'},
  terminalPanel: {flexShrink: 0, overflow: 'hidden'},
  tabListPadding: {paddingTop: 'var(--spacing-2)', paddingInlineStart: 'var(--spacing-2)'},
  center: {overflow: 'auto', minHeight: 0},
  whole: {flexShrink: 0, whiteSpace: 'nowrap'},
  wholeDock: {flex: '1 1 0', minHeight: 0, overflow: 'hidden', paddingInline: 'var(--spacing-3)'},
  page: {overflow: 'hidden', background: 'var(--color-background-body)', scrollbarColor: 'var(--color-border-emphasized) transparent'},
  sidebar: {flexShrink: 0, background: 'var(--color-background-muted)', borderInlineEnd: '1px solid var(--color-border)'},
  middle: {flex: '1 1 0', minWidth: 0, height: '100%'},
  /** One readable column, like a page. */
  column: {width: '100%', maxWidth: 780, marginInline: 'auto'},
  attention: {maxHeight: '45%', overflow: 'auto', flexShrink: 0},
  rightPane: {flexShrink: 0, height: '100%', minWidth: 0, overflow: 'hidden'},
  sideScroll: {overflow: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column'},
};

/** Tools that take the middle in the new layout; the others open at the right. */
const IN_THE_MIDDLE = ['chat', 'app', 'sharing'] as const;
/** Pages that can also stand at the right, beside another one. Your AI keeps its own page: it has the terminal. */
const PAGES = ['room', 'board', 'progress', 'teamwork', 'drawing', 'explore', 'terminals', 'health'] as const;
type Page = (typeof PAGES)[number];
const isPage = (id: string | null): id is Page => (PAGES as readonly (string | null)[]).includes(id);

/** Tools that belong together share one row in the short sidebar, with tabs above them. */
const GROUPS: Array<{label: string; views: View[]}> = [
  {label: 'Files', views: ['project', 'files', 'claims']},
  {label: 'Safety', views: ['rules', 'back', 'practice']},
];

type View = 'git' | 'project' | 'files' | 'notes' | 'claims' | 'chat' | 'sharing' | 'app' | 'rules' | 'back' | 'practice';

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
        for (const data of screen.current.update()) send({type: 'term', data: window.crewsync.coverProjectSecrets(data)});
      }, 120);
    },
    [send],
  );
}

function LiveFeed({state, myId, onLookBack}: {state: RoomState; myId: string | undefined; onLookBack: () => void}) {
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const {count, marked, showMore} = useShown('log', state.log.map(l => l.id), 10);
  const recent = state.log.slice(-count).reverse();
  return (
    <VStack gap={2} paddingInline={4} paddingBlock={4}>
      <HStack gap={3} vAlign="center">
        <Heading level={3} accessibilityLevel={2}>
          What's happening
        </Heading>
        <StackItem size="fill" />
        <Button label="Look back in time" size="sm" variant="ghost" onClick={onLookBack} />
      </HStack>
      <List density="compact">
        {recent.map(l => (
          <ListItem
            key={l.id}
            id={`log-${l.id}`}
            isSelected={marked === l.id}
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
      {state.log.length > count && (
        <HStack>
          <Button label="Show earlier" size="sm" variant="ghost" onClick={showMore} />
        </HStack>
      )}
    </VStack>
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
          <Card key={m.id} variant={shownLayout() === 'new' ? 'default' : colorFor(m.id)} padding={4}>
            <VStack gap={3}>
              <HStack gap={3} vAlign="center">
                <CrewAvatar id={m.id} name={m.name} size="lg" tooltip={false} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={seen(m, now)} />} />
                <VStack gap={0.5}>
                  <Text weight="semibold">{m.id === props.myId ? `${m.name} (you)` : m.name}</Text>
                  <Text type="supporting" color="secondary">
                    {[m.id === props.state.host ? 'Host' : null, m.role ?? null, systemName(m.system), agentName(m.agent), seen(m, now)].filter(Boolean).join(' · ')}
                  </Text>
                  <StatusLine member={m} />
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
              <GitOnCard member={m} />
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
  const {state, status, send, lastError, terms, sharers, peers} = useRoom(config, (byName, isClosed) => {
    setRemovedNote(isClosed ? `${byName === config?.identity?.name ? 'You' : byName} closed the room. Everyone keeps the project files on their own laptop.` : `${byName} removed you from the room. To come back you need a new invite.`);
    goInTour('room'); // where the note is, whatever page was open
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
  const bridge = useBridge(state, config?.identity?.id, config?.room?.roomId, status === 'connected', send);
  useMentionNotices(state, config?.identity?.id);
  useCrewPhotos(state, status === 'connected', send);
  const share = useTerminalSharing(shareTerminal && status === 'connected', send);
  // The new layout: one place in the middle, and at most one tool at the right of it.
  const isNew = shownLayout() === 'new';
  const [view, setViewNow] = useState<View>('chat');
  const [right, setRight] = useState<View | Page | 'browser' | 'editor' | null>(null);
  const rightNow = useRef(right);
  rightNow.current = right;
  const [chatTo, setChatTo] = useState('');
  const [centerTab, setCenterNow] = useState(isNew ? 'ai' : 'room');
  const setCenterTab = useCallback((tab: string) => (isNew && (tab === 'browser' || tab === 'editor') ? setRight(tab) : isNew && rightNow.current === tab ? undefined : setCenterNow(tab)), [isNew]); // a page already at the right stays there
  const setView = useCallback(
    (v: View) => {
      setViewNow(v);
      if (isNew && rightNow.current === v) return;
      if (isNew) (IN_THE_MIDDLE as readonly string[]).includes(v) ? setCenterNow(v) : setRight(v);
    },
    [isNew],
  );
  const [termTab, setTermTab] = useState('mine');
  const dock = useTerminals(setTermTab);
  const [projectsOpen, setProjectsOpen] = useState(false);
  useEffect(() => window.crewsync.onPromptCopied(title => setAiMessage(`Copied to your clipboard: ${title}`)), []);

  const reload = useCallback(() => void window.crewsync.config().then(setConfig), []);
  const files = useFiles();
  const guard = useGuard(state, config?.room?.roomId);
  useEffect(() => reload(), [reload]);

  const notesWidth = useResizable({defaultSize: 420, minSize: 300, maxSize: 1000});
  const wideWidth = useResizable({defaultSize: 640, minSize: 360, maxSize: 1400}); // your app and your files need more room
  const startPanel = useResizable({defaultSize: 340, minSize: 260, maxSize: 420, collapsible: true, collapsedSize: 0});
  const besideWidth = useResizable({defaultSize: 480, minSize: 340, maxSize: 1200});
  const bottomPanel = useResizable({defaultSize: 300, minSize: 120, maxSize: Infinity, direction: 'vertical', collapsible: true, collapsedSize: 40, defaultIsCollapsed: true});
  // Something asked to show one item (a pin, a notice, a search result): open the panel that has it.
  const jump = useJump();
  useEffect(() => {
    if (!jump) return;
    if (jump.kind === 'chat' || jump.kind === 'poll' || jump.kind === 'note') {
      setView(jump.kind === 'note' ? 'notes' : 'chat');
      if (startPanel.isCollapsed) startPanel.expand();
    } else setCenterTab(jump.kind === 'task' ? 'board' : jump.kind === 'told' ? 'explore' : jump.kind === 'log' ? 'room' : 'teamwork');
  }, [jump]);
  // A task a teammate's AI hands over is typed into your terminal, so open it to show your AI starting.
  const autoSay = useCallback((text: string) => {
    setAiMessage(text);
    bottomPanel.expand();
  }, [bottomPanel]);
  const dev = useDevServer(config?.projectDir, {
    show: () => {
      bottomPanel.expand();
      setTermTab('preview');
    },
    say: setAiMessage,
    showBrowser: () => browserOn() && setCenterTab('browser'),
  });
  const [previewOn, previewUrl] = [dev.isOn, dev.url];
  const servers = useServers({dir: config?.projectDir, dev, say: setAiMessage, show: setTermTab});
  const serverTabs = servers.running.map(r => r.terminal).join('\n');
  useEffect(() => setTermTab(t => (t.startsWith('server:') && !serverTabs.split('\n').includes(t) ? 'mine' : t)), [serverTabs]);
  useEffect(() => {
    if (!previewOn) setTermTab(t => (t === 'preview' ? 'mine' : t));
  }, [previewOn]);
  const [sideSpend, addSideSpend] = useSideSpend();
  const projects = useProjects();
  const openFiles = useOpenFiles();
  const [laptop, changeLaptop] = useLaptopSettings();
  const editorOn = !!laptop?.editor;
  const spentHere = useSpendToday(state, config?.identity?.id) + sideSpend;
  const spentToday = spentHere + projects.spentElsewhere; // the daily limit is for the person, not per project
  const tw = config?.room?.teamwork;
  const {costs, ranOn} = useCosts(state, config?.identity?.id, isOn(tw, 'costs'));
  const [toStart, setToStart] = useState<ToStart | null>(null);
  const [awaySince, closeCatchUp] = useAway(config?.room?.roomId, status === 'connected' && !!state);
  useExpertAnswers(state, config?.identity?.id, config?.room, status === 'connected', send, setAiMessage, spentToday, addSideSpend);
  useAutoWork(state, config?.identity?.id, config?.room, status === 'connected', send, autoSay, spentToday, ranOn);
  const aiAsk = useAiMessages({
    state,
    myId: config?.identity?.id,
    isSharing: config?.room?.sharing !== false,
    canSend: status === 'connected',
    send,
    say: autoSay,
    spentToday,
    dailyLimit: config?.room?.autoWorkLimit,
  });
  const aiWaiting = useAiWaiting(state, config?.identity?.id, autoSay);
  useGitShare(state, config?.identity?.id, status === 'connected', send);
  const [autoNext, setAutoNext] = useState(false);
  useEffect(() => setAutoNext(config?.room ? autoNextOn(config.room.roomId) : false), [config?.room?.roomId]);
  useAutoNext(state, config?.identity?.id, config?.room, autoNext, status === 'connected', send, autoSay, spentToday, ranOn);
  const [small, setSmall] = useState(false);
  useEffect(() => setSmall(config?.room ? takesSmall(config.room.roomId) : false), [config?.room?.roomId]);
  useAutoNext(state, config?.identity?.id, config?.room, small && !autoNext && !!laptop?.smallLane, status === 'connected', send, autoSay, spentToday, ranOn, true);
  usePlanAnswers(state, config?.identity?.id, autoSay);
  const watches = useWatches(state, config?.identity?.id, !!laptop?.watching, autoSay);
  const quality = useQuality(state, config?.identity?.id, config?.room, status === 'connected', send);
  const ahead = useAhead(state, config?.identity?.id, config?.room?.roomId);
  useCaptures(config?.room?.roomId, status === 'connected', send, setAiMessage);
  const toAi = (prompt: string, done: string) => void window.crewsync.feedAi('mine', prompt).then(r => autoSay(r.ok ? done : (r.error ?? 'Your AI could not be reached')));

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

  const [starterCopied, setStarterCopied] = useState(false);
  useEffect(() => {
    if (!starterCopied) return;
    const t = setTimeout(() => setStarterCopied(false), 4000);
    return () => clearTimeout(t);
  }, [starterCopied]);
  const copyStarter = () =>
    void navigator.clipboard.writeText(starterPrompt(state, me?.id, projectName, laptop ?? {})).then(
      () => (setStarterCopied(true), setAiMessage('Starter prompt copied. Paste it into your AI.')),
      () => setAiMessage('The prompt could not be copied.'),
    );

  // What your AI is told when it starts here: who is in the room now and how to work with them.
  const given = laptop?.autoStarter && config?.room && state ? starterPrompt(state, me?.id, projectName, laptop, true) : null;
  useEffect(() => void (laptop && window.crewsync.keepStarter(given)), [given, !laptop]);

  const [freshing, setFreshing] = useState<string | null>(null);
  useEffect(() => window.crewsync.onFreshStep(() => setAiMessage('The summary is written. Your AI starts again with a clean session.')), []);
  const freshStart = (id: string) => {
    bottomPanel.expand();
    setFreshing(id);
    setAiMessage('Your AI is writing down where it is. Its session is only emptied after that.');
    void window.crewsync.freshStart(id).then(r => {
      setFreshing(null);
      setAiMessage(r.ok ? 'Fresh start done. Your AI read its summary and carries on.' : (r.error ?? 'The fresh start did not work'));
    });
  };

  const activity: Array<{id: View; label: string; icon: typeof UserGroupIcon}> = [
    {id: 'chat', label: 'Chat', icon: ChatBubbleLeftRightIcon},
    {id: 'notes', label: 'Notes', icon: DocumentTextIcon},
    {id: 'project', label: 'Project files', icon: FolderIcon},
    {id: 'files', label: 'File sharing', icon: ArrowsRightLeftIcon},
    {id: 'claims', label: 'Claims', icon: LockClosedIcon},
    {id: 'git', label: 'Git', icon: CodeBracketIcon},
    {id: 'rules', label: 'Rules', icon: ShieldCheckIcon},
    {id: 'back', label: 'Undo and look back', icon: ClockIcon},
    ...(laptop?.practice ? [{id: 'practice' as const, label: 'Practice', icon: BeakerIcon}] : []),
  ];

  const titleOf = (v: View) => (v === 'sharing' ? 'Room settings' : v === 'app' ? 'App settings' : activity.find(a => a.id === v)?.label);
  const groupOf = (v: View) => (isNew && laptop?.shortSidebar ? GROUPS.find(g => g.views.includes(v)) : undefined);
  const sideFor = (view: View, isBeside = false) => (
    <VStack gap={4} style={styles.sidePanel}>
      {groupOf(view) && (
        <TabList value={view} onChange={v => setView(v as View)} size="sm" hasDivider>
          {activity.filter(a => groupOf(view)!.views.includes(a.id)).map(a => (
            <Tab key={a.id} value={a.id} label={a.label} />
          ))}
        </TabList>
      )}
      {isNew && !isBeside && (IN_THE_MIDDLE as readonly string[]).includes(view) ? (
        <VisuallyHidden as="h2">{titleOf(view)}</VisuallyHidden> // the bar above already says it
      ) : (
        <Heading level={4} accessibilityLevel={2}>
          {titleOf(view)}
        </Heading>
      )}
      <StackItem size="fill" style={styles.sideScroll}>
        {view === 'git' && <GitPanel state={state} canSend={status === 'connected'} send={send} />}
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
        {view === 'practice' && laptop?.practice && <PracticePanel state={state} myId={me?.id} canOpen={dock.canAdd} openTerminal={() => (bottomPanel.expand(), dock.add('Practice'))} closeTerminals={() => dock.dropNamed('Practice')} />}
        {view === 'files' && <FilesPanel view={files.view} refresh={files.refresh} state={state} inRoom={!!config?.room} onChanged={reload} />}
        {view === 'notes' && <NotesPanel state={state} canSend={status === 'connected'} send={send} lastError={lastError} />}
        {view === 'claims' && <ClaimsPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} />}
        {view === 'chat' && <ChatPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} lastError={lastError} to={chatTo} setTo={setChatTo} />}
        {view === 'rules' && <RulesPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} lastError={lastError} guard={guard} />}
        {view === 'back' && <LookBackPanel state={state} myId={me?.id} canSend={status === 'connected'} send={send} guard={guard} />}
        {view === 'app' && config && (
          <SettingsSearch>
            <Text color="secondary">For CrewSync on this laptop, in every project.</Text>
            <SettingsSection id="laptop" title="Look and window" about="Colours, text size, layout, quiet hours, quick capture">
              <LookSettings />
              {isNew && <LayoutSettings />}
              <QuietSettings />
              {isNew && <MessageBoxSettings />}
              <TraySettings />
              <CaptureSettings />
              <TourSettings />
            </SettingsSection>
            <SettingsSection id="extra-ai" title="AI helpers" about="Skills, borrowing an AI, plans, small fixes, risky commands">
              <AiExtraSettings />
            </SettingsSection>
            <SettingsSection id="extra-see" title="Seeing the project" about="Explore, changes in plain words, unused files, search">
              <SeeSettings />
            </SettingsSection>
            <SettingsSection id="extra-app" title="Tools for your running app" about="Errors, broken links, words, colours, slow internet">
              <AppToolSettings />
            </SettingsSection>
            <SettingsSection id="extra-together" title="Calls, drawing and previews" about="My list, voice, screens, drawing board, image shelf, preview link">
              <TogetherSettings />
            </SettingsSection>
            <SettingsSection id="saving" title="Projects and saving" about="Where projects go, autosave, older versions">
              <SavingSettings />
              <ProjectSettings />
            </SettingsSection>
            <SettingsSection id="tools" title="Editor, browser and terminal" about="Several terminals, clipboard, pair mode, recordings">
              <TerminalSettings />
              <EditorSettings />
              <PairSettings />
              <ReplaySettings />
              <BrowserSettings onChanged={reload} />
            </SettingsSection>
            <SettingsSection id="chat" title="Chat and pictures" about="Reactions, votes, mentions, photos">
              <ChatSettings />
              <PictureSettings onChanged={reload} />
            </SettingsSection>
            <SetupSection terminal="mine" say={setAiMessage} />
            <SettingsSection id="updates" title="Updates, news and help" about="Version, invite links, report a problem, copy of your settings">
              <AppSettings />
              <CareSettings />
            </SettingsSection>
          </SettingsSearch>
        )}
        {view === 'sharing' && config && (
          <SettingsSearch>
            <Text color="secondary">{config.room ? `For ${projectName} and the room it is in.` : `For ${projectName}.`}</Text>
            <SettingsMatch id="sharing" about="Sharing, leave the room">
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
            </SettingsMatch>
            {config.room && <FinishRoom state={state} myId={me?.id} projectName={projectName} canSend={status === 'connected'} send={send} />}
            <SettingsSection id="dev" title="Dev server" about="Start your app by itself, which script, where it opens">
              <DevServerSettings key={config.projectDir} dir={config.projectDir} dev={dev} />
            </SettingsSection>
            {config.room && (
              <SettingsSection id="ais" title="AIs writing to each other" about="Who may write to your AI">
                <AiMessageSettings state={state} />
              </SettingsSection>
            )}
            {config.room && (
              <SettingsSection id="outside" title="Phone, Discord and Slack" about="Use the room away from this laptop">
                <PhoneSettings key={config.room.roomId} roomId={config.room.roomId} />
                <BridgeSettings bridge={bridge} state={state} />
              </SettingsSection>
            )}
            <SettingsSection id="work" title="Planning, Git and teamwork" about="Progress, usage, pipelines, questions to AIs">
              {state && me && <TrackingSettings state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
              <GitSwitches inRoom={!!config.room} />
              <TeamworkSettings config={config} onChanged={reload} />
            </SettingsSection>
            <SettingsSection id="about" title="About this room" about="Room, relay, project folder, version">
              <MetadataList>
                <MetadataListItem label="Room">{config.room?.roomId ?? 'None'}</MetadataListItem>
                <MetadataListItem label="Relay">{config.room?.relay ?? 'None'}</MetadataListItem>
                <MetadataListItem label="Project">{config.projectDir}</MetadataListItem>
                <MetadataListItem label="App">{`Electron ${config.versions.electron}`}</MetadataListItem>
              </MetadataList>
            </SettingsSection>
          </SettingsSearch>
        )}
      </StackItem>
    </VStack>
  );

  // Without a room, or while paused, there is something to do first: the Room page says what.
  const page = isNew && centerTab === 'ai' && (status === 'no-room' || status === 'paused') ? 'room' : centerTab;
  const isAiPage = isNew && page === 'ai';
  const isEditorShown = editorOn && openFiles.files.length > 0 && (isNew ? right === 'editor' : centerTab === 'editor');
  const isDockShut = !isAiPage && bottomPanel.isCollapsed;
  // The pieces both layouts are put together from.
  useDrawingPicture(state);
  useShelf(state, me?.id);
  const call = useCall({state, status, myId: me?.id, send, peers});
  // A tool open at the right leaves little room for the terminal's own line.
  const isTight = isNew && !!right;
  const topActions = (
    <>
            <AppShareSign status={status} state={state} />
            <PublicLinkSign />
            <UpdateButton />
            <CloseDialog />
            <PairRequest view={pair} />
            {state && me && members.length > 0 && (
              <HStack gap={2} vAlign="center" wrap="wrap">
                <CallButton use={call} canSend={status === 'connected'} hasOthers={members.length > 1} />
                <RoomSearch state={state} myId={me.id} onOpen={editorOn ? p => (openFiles.open(p), setCenterTab('editor')) : undefined} />
                <SplitWorkButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                <HandoffButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                <InviteButton isDisabled={status !== 'connected' || (!!state.hostOnlyInvites && state.host !== me.id)} />
              </HStack>
            )}
    </>
  );
  const [isChecking, setIsChecking] = useState(false);
  const goInTour = (page: string) => (page === 'chat' ? setView('chat') : setCenterTab(page === 'ai' && !isNew ? 'room' : page));
  const connectionButton = laptop?.connectionCheck && config?.room && status !== 'paused' && (
    <Button label="Check the connection" tooltip="Check the connection" isIconOnly size="sm" variant="ghost" icon={<Icon icon={SignalIcon} size="sm" />} onClick={() => setIsChecking(true)} />
  );
  const dialogs = (
    <>
            <Tour onGo={goInTour} />
            <WhatsNew />
            <ConnectionDialog isOpen={isChecking} onClose={() => setIsChecking(false)} status={status} statusText={statusText[status]} relay={config?.room?.relay ?? null} state={state} myId={me?.id} />
            {state && me && status !== 'no-room' && <PendingTemplate state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
          {config && <InviteLinkDialog config={config} onJoined={reload} />}
          <StartTaskDialog
            task={toStart}
            onClose={() => setToStart(null)}
            state={state}
            myId={me?.id}
            allowed={tw?.models}
            showCost={isOn(tw, 'costs')}
            costs={costs}
            onStart={(prompt, model) => {
              const ai = state?.members.find(m => m.id === me?.id)?.ai;
              void window.crewsync.feedAi('mine', prompt, {model, isFree: ai?.state === 'idle'}).then(r => {
                if (r.ok && !r.note) ranOn(model);
                autoSay(r.ok ? (r.note ?? 'Your AI started on it') : `Couldn't start your AI: ${r.error}`);
              });
            }}
          />
    </>
  );
  const guardNotices = (
    <>
                        {config?.room && <GuardrailNotices state={state} myId={me?.id} canSend={status === 'connected'} send={send} guard={guard} onReadRules={() => setView('rules')} onSay={setAiMessage} />}
                        <CallBar use={call} state={state} canSend={status === 'connected'} send={send} />
                        {state && me && <LendAndStuckNotices state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
                        {state && me && <PlanNotices state={state} myId={me.id} canSend={status === 'connected'} send={send} />}
                        {state && me && <RaceNotice state={state} myId={me.id} canSend={status === 'connected'} send={send} say={autoSay} />}
                        {state && <AiMessageAsk ask={aiAsk} state={state} />}
                        <TryAsks ahead={ahead} />
                        {state && me && <SwapNotices state={state} myId={me.id} canSend={status === 'connected'} send={send} ahead={ahead} toAi={toAi} />}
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
    </>
  );
  const notices = state && (
    <>
                              <IncomingNotice view={files.view} state={state} onOpen={() => setView('files')} />
                              <HeldNotice view={files.view} onOpen={() => setView('files')} />
                              <QualityNotices q={quality} state={state} onOpen={() => setCenterTab('health')} />
                              <AheadNotices ahead={ahead} onOpen={() => setCenterTab('health')} />
                              {me && awaySince && isOn(tw, 'catchUp') && <CatchUpCard state={state} myId={me.id} since={awaySince} onClose={closeCatchUp} />}
                              {me && isOn(tw, 'leaving') && <LeavingCards state={state} myId={me.id} canSend={status === 'connected'} send={send} onStart={setToStart} />}
                              <BackupNotices state={state} myId={me?.id} />
                              <ReplayAsks view={replay} />
    </>
  );
  const inbox = state && (
    <>
                              {me && <HandoffInbox state={state} myId={me.id} canSend={status === 'connected'} send={send} onStart={h => {
                                const from = state.members.find(m => m.id === h.from)?.name ?? 'A teammate';
                                setToStart({title: h.task, about: h.next, prompt: autoWorkPrompt(h, from), model: h.model, suggestedBy: from});
                              }} />}
    </>
  );
  const editorPane = (
    <>
                        {editorOn && openFiles.files.length > 0 && (
                          <StackItem size="fill" style={{minHeight: 0, display: isEditorShown ? undefined : 'none'}}>
                            <EditorPane
                              open={openFiles}
                              isHidden={!isEditorShown}
                              state={state}
                              myId={me?.id}
                              canSend={status === 'connected'}
                              filesShared={config?.room?.files === true}
                              send={send}
                              colorOf={id => `var(--color-icon-${colorFor(id)})`}
                            />
                          </StackItem>
                        )}
    </>
  );
  const browserPane = (
                            <BrowserPanel
                              state={state}
                              myId={me?.id}
                              canSend={status === 'connected'}
                              send={send}
                              previewUrl={previewUrl}
                              servers={servers}
                              onAi={text => (setTermTab('mine'), autoSay(text))}
                            />
  );
  /** One page. In the new layout it can also stand at the right, beside another one. */
  const centreFor = (tab: string) => (
                        <StackItem size="fill" style={{...styles.center, ...(!isNew && isEditorShown ? {display: 'none'} : {})}}>
                          {tab === 'terminals' ? (
                            <VStack gap={0}>
                              <WatchGrid state={state} sharers={sharers} terms={terms} pair={pair} onQuote={(who, lines) => (askQuote(who, lines), setView('chat'))} />
                              <ReplayPanel view={replay} inRoom={!!config?.room} />
                            </VStack>
                          ) : tab === 'browser' && browserOn() ? (
                            browserPane
                          ) : tab === 'progress' && state && me && status !== 'no-room' ? (
                            <ProgressPanel state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                          ) : tab === 'health' && state && me && status !== 'no-room' ? (
                            <HealthTab q={quality} state={state} myId={me.id} canSend={status === 'connected'} autoWorkLimit={config?.room?.autoWorkLimit} onChanged={reload} tools={{ahead, say: setAiMessage, toAi, message: id => (setChatTo(id), setView('chat')), terminal: () => (bottomPanel.expand(), setTermTab('mine'))}} />
                          ) : tab === 'drawing' && laptop?.drawing ? (
                            <DrawingPage state={state} myId={me?.id} canSend={status === 'connected'} send={send} onAi={text => (setTermTab('mine'), autoSay(text))} />
                          ) : tab === 'explore' && laptop?.explore ? (
                            <ExplorePage state={state} myId={me?.id} canSend={status === 'connected'} send={send} onOpen={editorOn ? p => (openFiles.open(p), setCenterTab('editor')) : undefined} onAi={text => (setTermTab('mine'), autoSay(text))} />
                          ) : tab === 'teamwork' && hasTeamwork(tw, laptop, !!state?.extras?.plans?.length) && state && me && status !== 'no-room' ? (
                            <TeamworkPanel state={state} myId={me.id} settings={tw} canSend={status === 'connected'} send={send} lastError={lastError} onStart={setToStart} watches={watches} onInserted={() => autoSay("It's in your AI's input box. Read it and press Enter to send it.")} />
                          ) : tab === 'board' && state && me && status !== 'no-room' ? (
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
                              {config?.room && laptop?.smallLane && (
                                <VStack paddingInline={4} paddingBlockStart={4} style={{maxWidth: 640}}>
                                  <SmallFixes state={state} canSend={status === 'connected'} send={send} takes={small} onTakes={v => (setTakesSmall(config.room!.roomId, v), setSmall(v))} />
                                </VStack>
                              )}
                              <HStack paddingInline={4} paddingBlockStart={4}>
                                <KickoffButton state={state} myId={me.id} canSend={status === 'connected'} send={send} />
                              </HStack>
                              <BoardPanel state={state} myId={me.id} canSend={status === 'connected'} send={send} onStart={t => setToStart({title: t.title, about: t.detail, prompt: boardPrompt(t), model: t.model, suggestedBy: state.members.find(m => m.id === t.by)?.name})} />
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
                              {!isAiPage && notices}
                              {me && (
                                <VStack gap={3} paddingInline={4} paddingBlockStart={state.goal || state.milestones?.length ? 4 : 0}>
                                  <MilestoneBanner key={state.roomId} state={state} />
                                  <GoalCard state={state} myId={me.id} canSend={status === 'connected'} send={send} isQuiet />
                                </VStack>
                              )}
                              {!isAiPage && inbox}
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
                                        canSwap={laptop?.swapSeats}
                                        onMessage={id => {
                                          setChatTo(id);
                                          setView('chat');
                                        }}
                                      />
                                    ) : null
                                  }
                                />
                              </VStack>
                              <LiveFeed state={state} myId={me?.id} onLookBack={() => setView('back')} />
                            </VStack>
                          ) : (
                            <EmptyState
                              icon={<Icon icon={CommandLineIcon} size="lg" />}
                              title={status === 'offline' ? "Can't reach the room" : 'Opening the room'}
                              description={status === 'offline' ? 'CrewSync keeps trying by itself. Your AI and your files work as usual meanwhile.' : 'This takes a moment.'}
                              actions={status === 'offline' ? connectionButton || undefined : undefined}
                            />
                          )}
                        </StackItem>
  );
  const termDock = (
                        <Stack direction="vertical" height={isDockShut || isAiPage ? undefined : bottomPanel.size} style={isAiPage ? styles.wholeDock : styles.terminalPanel}>
                            <HStack gap={2} vAlign="center" paddingInlineEnd={3} paddingInlineStart={2}>
                              {!isAiPage && (
                              <Button
                                label={isDockShut ? 'Show terminal' : 'Hide terminal'}
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                icon={<Icon icon={isDockShut ? ChevronUpIcon : ChevronDownIcon} size="sm" />}
                                onClick={() => (isDockShut ? bottomPanel.expand() : bottomPanel.collapse())}
                              />
                              )}
                              <StackItem size="fill">
                                <TabList value={termTab} onChange={setTermTab} size="sm" hasDivider={false} style={styles.tabListPadding}>
                                  <Tab label={`${me?.name ?? 'You'} · terminal`} value="mine" />
                                  {dock.extra.map(t => (
                                    <Tab key={t.id} label={t.name} value={t.id} />
                                  ))}
                                  {previewOn && <Tab label={previewUrl ? `Preview · ${previewUrl}` : 'Preview'} value="preview" />}
                                  {servers.running.map(r => (
                                    <Tab key={r.terminal} label={r.name} value={r.terminal} />
                                  ))}
                                </TabList>
                              </StackItem>
                              {dock.canAdd && (
                                <Button
                                  label="New terminal"
                                  tooltip="New terminal"
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  icon={<Icon icon={PlusIcon} size="sm" />}
                                  onClick={() => {
                                    bottomPanel.expand();
                                    dock.add();
                                  }}
                                />
                              )}
                              {dock.dialogs}
                              {aiMessage && !isTight && <Text type="supporting" color="secondary">{aiMessage}</Text>}
                              <HStack gap={1.5} vAlign="center" style={styles.whole}>
                                <StatusDot variant={shareTerminal && status === 'connected' && (termTab === 'mine' || termTab === 'preview') ? 'success' : 'neutral'} label="" />
                                <Text type="supporting" color="secondary">
                                  {shareTerminal && status === 'connected' && (termTab === 'mine' || termTab === 'preview') ? (isTight ? 'Watched' : 'Your crew can watch') : isTight ? 'Private' : 'Only you can see this'}
                                </Text>
                                <ReplayKeepers view={replay} />
                              </HStack>
                              {(() => {
                                const installed = (config?.agents ?? []).filter(a => a.installed);
                                const start = (a: {id: string; name: string}) => {
                                  bottomPanel.expand();
                                  void window.crewsync.startAi(termTab === 'preview' || termTab.startsWith('server:') ? 'mine' : termTab, a.id).then(r => setAiMessage(r.ok ? (laptop?.autoStarter && a.id === 'claude-code' ? `${a.name} started. It knows about CrewSync and your crew` : laptop?.starterPrompt ? `${a.name} started. Paste the starter prompt into it first` : `${a.name} started in your terminal`) : (r.error ?? 'Could not start')));
                                };
                                const more = [
                                  ...(laptop?.freshStart && !termTab.startsWith('server:') && termTab !== 'preview' ? [{label: freshing ? 'Fresh start under way' : 'Fresh start for my AI', isDisabled: !!freshing, onClick: () => freshStart(termTab)}] : []),
                                  ...installed.slice(1).map(a => ({label: `Start ${a.name}`, isDisabled: !config?.room, onClick: () => start(a)})),
                                  ...(dock.extra.length ? [{label: dock.isSplit ? 'Show one at a time' : 'Show side by side', onClick: dock.toggleSplit}] : []),
                                  ...(termTab.startsWith('extra-')
                                    ? [
                                        {label: 'Rename this terminal', onClick: () => dock.rename(termTab)},
                                        {label: 'Close this terminal', onClick: () => void dock.close(termTab)},
                                      ]
                                    : []),
                                  ...(laptop?.starterPrompt && isTight ? [{label: 'Copy starter prompt', onClick: copyStarter}] : []),
                                  dev.isBusy ? {label: 'Stop the app', onClick: dev.stop} : {label: dev.state === 'stopped' ? 'Start the app again' : 'Preview the app', onClick: () => dev.start()},
                                  {label: 'Dev server options', onClick: () => setView('sharing')},
                                ];
                                return (
                                  <>
                                    {installed[0] && (
                                      <Button
                                        label={`Start ${installed[0].name}`}
                                        size="sm"
                                        style={styles.whole}
                                        variant={isNew ? 'secondary' : 'primary'}
                                        icon={<Icon icon={CommandLineIcon} size="sm" />}
                                        isDisabled={!config?.room}
                                        onClick={() => start(installed[0])}
                                      />
                                    )}
                                    {laptop?.starterPrompt && !isTight && (
                                      <Button
                                        data-tour="starter"
                                        label={starterCopied ? 'Copied, now paste it' : 'Copy starter prompt'}
                                        tooltip="Paste it into your AI at the start, so it knows CrewSync and your crew"
                                        size="sm"
                                        variant="ghost"
                                        style={styles.whole}
                                        onClick={copyStarter}
                                      />
                                    )}
                                    <MoreMenu label="More terminal actions" size="sm" items={more} alignment="end" />
                                  </>
                                );
                              })()}
                            </HStack>
                            {aiMessage && isTight && <Text type="supporting" color="secondary">{aiMessage}</Text>}
                            {config && (
                              <Stack direction="horizontal" gap={2} style={{flex: 1, minHeight: 0, minWidth: 0, display: isDockShut ? 'none' : undefined}}>
                                <Terminal id="mine" onOutput={share} isHidden={isDockShut || (termTab !== 'mine' && !dock.isSplit)} />
                                {dock.extra.map((t, i) => (
                                  <Terminal key={t.id} id={t.id} isHidden={isDockShut || (termTab !== t.id && !(dock.isSplit && !termTab.startsWith('extra-') && i === dock.extra.length - 1))} />
                                ))}
                                {previewOn && <Terminal id="preview" isHidden={isDockShut || termTab !== 'preview'} />}
                                {servers.running.map(r => (
                                  <Terminal key={r.terminal} id={r.terminal} isHidden={isDockShut || termTab !== r.terminal} />
                                ))}
                              </Stack>
                            )}
                        </Stack>
  );

  if (config && !config.identity) return <WelcomeName onDone={reload} />;

  if (isNew) {
    const todo = (state?.board ?? []).filter(t => t.status === 'todo').length;
    const inRoom = !!state && !!me && status !== 'no-room';
    const all: NavRow[] = [
      {id: 'ai', label: 'Your AI', icon: SparklesIcon},
      {id: 'room', label: 'Room', icon: UserGroupIcon},
      {id: 'chat', label: 'Chat', icon: ChatBubbleLeftRightIcon},
      {id: 'board', label: 'Board', icon: ViewColumnsIcon, count: todo},
      {id: 'progress', label: 'Progress', icon: ChartBarIcon},
      ...(hasTeamwork(tw, laptop, !!state?.extras?.plans?.length) ? [{id: 'teamwork', label: 'Teamwork', icon: PuzzlePieceIcon}] : []),
      ...(laptop?.drawing ? [{id: 'drawing', label: 'Drawing', icon: PencilIcon}] : []),
      ...(laptop?.explore ? [{id: 'explore', label: 'Explore', icon: MapIcon}] : []),
      {id: 'terminals', label: 'Terminals', icon: WindowIcon, count: sharers.length},
      {id: 'health', label: 'Project health', icon: HeartIcon, count: quality.waiting + ahead.waiting},
    ];
    const isShort = laptop?.shortSidebar !== false;
    const OFTEN = ['ai', 'room', 'chat', 'board'];
    const tools: NavRow[] = [
      ...(editorOn && openFiles.files.length > 0 ? [{id: 'editor', label: 'Editor', icon: DocumentTextIcon}] : []),
      ...(browserOn() ? [{id: 'browser', label: 'Browser', icon: GlobeAltIcon}] : []),
      ...(isShort
        ? activity.filter(a => a.id !== 'chat').flatMap(a => {
            const group = groupOf(a.id);
            return !group ? [a] : group.views[0] === a.id ? [{...a, label: group.label}] : [];
          })
        : activity.filter(a => a.id !== 'chat')),
    ];
    const settings: NavRow[] = [
      {id: 'app', label: 'App settings', icon: Cog6ToothIcon},
      {id: 'sharing', label: 'Room settings', icon: AdjustmentsHorizontalIcon},
    ];
    // The editor closes with its last file, and the browser when it is turned off.
    const shownRight = (right === 'editor' && !isEditorShown) || (right === 'browser' && !browserOn()) || right === page || (isPage(right) && (!inRoom || !all.some(p => p.id === right))) ? null : right;
    const isBeside = isPage(shownRight) || shownRight === 'chat';
    const open = (id: string) => {
      if (id === page) return;
      if (id === shownRight && (isPage(id) || id === 'chat')) {
        // A page that stood at the right moves to the middle.
        setRight(null);
        rightNow.current = null;
      }
      const group = groupOf(id as View);
      if (group && shownRight && group.views.includes(shownRight as View)) return;
      if ([...all, ...settings].some(p => p.id === id)) return (IN_THE_MIDDLE as readonly string[]).includes(id) ? setView(id as View) : setCenterTab(id);
      if (id === 'editor' || id === 'browser') setRight(id);
      else setView(id as View);
    };
    const rightPanel = shownRight === 'browser' || shownRight === 'editor' ? wideWidth : isBeside ? besideWidth : notesWidth;
    const isMiddleView = (IN_THE_MIDDLE as readonly string[]).includes(page);
    const here = config?.projectDir.toLowerCase();
    return (
      <>
        <VisuallyHidden as="h1">CrewSync</VisuallyHidden>
        {dialogs}
        {config && <ProjectsPage isOpen={projectsOpen} onClose={() => setProjectsOpen(false)} relay={config.room?.relay ?? config.defaultRelay} />}
        <Stack direction="horizontal" height="100vh" style={styles.page}>
          <Stack direction="vertical" height="100%" style={styles.sidebar}>
          <Sidebar
            top={<ProjectMenu name={projectName} projects={projects} onOpen={() => setProjectsOpen(true)} />}
            places={isShort ? all.filter(p => OFTEN.includes(p.id)) : all}
            more={isShort ? all.filter(p => !OFTEN.includes(p.id)) : []}
            tools={tools}
            settings={settings}
            isOpen={id => id === page || id === shownRight || (!!shownRight && !!groupOf(id as View)?.views.includes(shownRight as View))}
            onGo={open}
            projects={projects.open.filter(p => !p.here && p.dir.toLowerCase() !== here).map(p => ({dir: p.dir, name: p.summary.project, needsYou: p.summary.needsYou.length > 0, unread: p.summary.unread}))}
            onProject={dir => void window.crewsync.projects.open(dir)}
            state={state}
            members={members}
            myId={me?.id}
            onPerson={() => setCenterTab('room')}
            status={
              <VStack gap={0}>
              <HStack gap={1.5} vAlign="center" paddingInline={2} paddingBlock={1}>
                <StatusDot variant={statusVariant[status]} label={statusText[status]} />
                <Text type="supporting" color="secondary">
                  {statusText[status]}
                </Text>
                {config?.room && (
                  <Text type="supporting" color="secondary">
                    {online} of {members.length} online
                  </Text>
                )}
                {connectionButton}
              </HStack>
              <AwakeSign />
              </VStack>
            }
          />
          </Stack>
          <Stack direction="vertical" role="main" style={styles.middle}>
            <HStack gap={2} vAlign="center" wrap="wrap" paddingInline={4} paddingBlock={2}>
              <Text weight="semibold" maxLines={1} style={styles.whole}>
                {[...all, ...settings].find(p => p.id === page)?.label}
              </Text>
              {inRoom && laptop?.sideBySide && (
                <DropdownMenu
                  button={{label: 'Show another page beside this one', isIconOnly: true, icon: <Icon icon={ViewColumnsIcon} size="sm" />, size: 'sm', variant: 'ghost', tooltip: 'Show another page beside this one'}}
                  items={[
                    ...all.filter(p => p.id !== 'ai' && p.id !== page).map(p => ({label: p.label, onClick: () => setRight(p.id as Page | 'chat')})),
                    ...(isBeside ? [{label: 'Only this page', onClick: () => setRight(null)}] : []),
                  ]}
                />
              )}
              <StackItem size="fill" />
              {topActions}
            </HStack>
            {config?.room && guardNotices}
            <PairBar view={pair} onShow={() => setCenterTab('terminals')} />
            {isAiPage ? (
              <Stack direction="vertical" style={styles.attention}>
                {inRoom && notices}
                {inRoom && inbox}
              </Stack>
            ) : (
              <StackItem size="fill" style={styles.center}>
                <Stack direction="vertical" height={isMiddleView ? '100%' : undefined} style={isMiddleView ? styles.column : undefined}>
                  {isMiddleView ? sideFor(page as View) : centreFor(centerTab)}
                </Stack>
              </StackItem>
            )}
            {!isAiPage && !isDockShut && <ResizeHandle direction="vertical" hasDivider isReversed isAlwaysVisible={false} resizable={bottomPanel.props} label="Resize terminal" />}
            {isDockShut && <Divider />}
            {termDock}
            {(isAiPage || laptop?.messageFloat) && laptop?.messageBox !== false && (
              <MessageBox state={state} myId={me?.id} canSend={status === 'connected'} send={send} say={setAiMessage} terminal={termTab === 'preview' || termTab.startsWith('server:') ? 'mine' : termTab} isFloating={!!laptop?.messageFloat} onFloat={on => changeLaptop({messageFloat: on})} />
            )}
          </Stack>
          {shownRight && <ResizeHandle direction="horizontal" hasDivider isReversed isAlwaysVisible={false} resizable={rightPanel.props} label="Resize side panel" />}
          <Stack direction="vertical" width={rightPanel.size} style={{...styles.rightPane, ...(shownRight ? {} : {display: 'none'})}}>
            <HStack vAlign="center" paddingInline={2} paddingBlockStart={2}>
              {isPage(shownRight) && (
                <Text weight="semibold" style={{paddingInlineStart: 8}}>
                  {all.find(p => p.id === shownRight)?.label}
                </Text>
              )}
              <StackItem size="fill" />
              <Button label="Close side panel" tooltip="Close side panel" isIconOnly size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} size="sm" />} onClick={() => setRight(null)} />
            </HStack>
            {editorPane}
            {shownRight === 'browser' && (
              <StackItem size="fill" style={styles.center}>
                {browserPane}
              </StackItem>
            )}
            {shownRight && shownRight !== 'browser' && shownRight !== 'editor' && (
              <StackItem size="fill" style={styles.center}>
                {isPage(shownRight) ? centreFor(shownRight) : sideFor(shownRight, true)}
              </StackItem>
            )}
          </Stack>
        </Stack>
      </>
    );
  }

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
              <ProjectMenu name={projectName} projects={projects} onOpen={() => setProjectsOpen(true)} />
              {config && <ProjectsPage isOpen={projectsOpen} onClose={() => setProjectsOpen(false)} relay={config.room?.relay ?? config.defaultRelay} />}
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
                  <CrewAvatar key={m.id} id={m.id} name={m.name} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={m.online ? 'online' : 'offline'} />} />
                ))}
              </AvatarGroup>
            )}
            <StackItem size="fill" />
            {topActions}
          </HStack>
        </LayoutHeader>
      }
      footer={
        <LayoutFooter hasDivider padding={1}>
          {dialogs}
          <HStack gap={4} vAlign="center" paddingInline={2}>
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={statusVariant[status]} label={statusText[status]} />
              <Text type="supporting">{statusText[status]}</Text>
              {connectionButton}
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
                    label="App settings"
                    tooltip="App settings"
                    isIconOnly
                    variant={view === 'app' && !startPanel.isCollapsed ? 'secondary' : 'ghost'}
                    icon={<Icon icon={Cog6ToothIcon} size="md" />}
                    onClick={() => setView('app')}
                  />
                  <Button
                    label="Room settings"
                    tooltip="Room settings"
                    isIconOnly
                    variant={view === 'sharing' && !startPanel.isCollapsed ? 'secondary' : 'ghost'}
                    icon={<Icon icon={AdjustmentsHorizontalIcon} size="md" />}
                    onClick={() => setView('sharing')}
                  />
                </VStack>
                <Divider orientation="vertical" />
                {!startPanel.isCollapsed && (
                  <LayoutPanel width={startPanel.size} hasDivider={false} padding={0}>
                    {sideFor(view)}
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
                        {guardNotices}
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
                          {browserOn() && <Tab label="Browser" value="browser" />}
                          <Tab label="Progress" value="progress" />
                          {hasTeamwork(tw, laptop, !!state?.extras?.plans?.length) && <Tab label="Teamwork" value="teamwork" />}
                          {laptop?.drawing && <Tab label="Drawing" value="drawing" />}
                          {laptop?.explore && <Tab label="Explore" value="explore" />}
                          <Tab label="Terminals" value="terminals" endContent={sharers.length ? <Badge label={String(sharers.length)} /> : undefined} />
                          <Tab label="Project health" value="health" endContent={quality.waiting + ahead.waiting ? <Badge label={String(quality.waiting + ahead.waiting)} /> : undefined} />
                          {editorOn && openFiles.files.length > 0 && <Tab label="Editor" value="editor" />}
                        </TabList>
                        <PairBar view={pair} onShow={() => setCenterTab('terminals')} />
                        {editorPane}
                        {centreFor(centerTab)}
                        {!bottomPanel.isCollapsed && (
                          <ResizeHandle direction="vertical" hasDivider isReversed isAlwaysVisible={false} resizable={bottomPanel.props} label="Resize terminal" />
                        )}
                        {bottomPanel.isCollapsed && <Divider />}
                        {termDock}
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
