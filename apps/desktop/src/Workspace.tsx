// CrewSync main window: an IDE-style workspace.
// Activity bar | side panel (crew, notes, claims) | room tabs + terminals | details,
// with a status bar along the bottom. Built from the Astryx "ide" template.
import {useEffect, useState, type CSSProperties} from 'react';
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
  DocumentTextIcon,
  LockClosedIcon,
  ChatBubbleLeftRightIcon,
  Cog6ToothIcon,
  CommandLineIcon,
} from '@heroicons/react/24/outline';
import type {CrewsyncConfig} from '../electron/preload';
import {useRoom, type RoomStatus} from './useRoom';
import Terminal from './Terminal';

const styles: Record<string, CSSProperties> = {
  fill: {height: '100%'},
  sidePanel: {padding: 'var(--spacing-3)', minWidth: 0, height: '100%'},
  terminalPanel: {flexShrink: 0, overflow: 'hidden'},
  tabListPadding: {paddingTop: 'var(--spacing-2)', paddingInlineStart: 'var(--spacing-2)'},
  center: {overflow: 'auto', minHeight: 0},
};

type View = 'crew' | 'notes' | 'claims' | 'chat';

function seen(m: Member, now: number) {
  if (m.online) return 'Online';
  const min = Math.round((now - m.lastSeen) / 60_000);
  return min < 1 ? 'Offline, just now' : min < 60 ? `Offline, ${min} min ago` : `Offline, ${Math.round(min / 60)} h ago`;
}

// Who is doing what: one row per person in the room.
function crewColumns(myId: string | undefined, now: number): TableColumn<Member>[] {
  return [
    {
      key: 'name',
      header: 'Person',
      renderCell: m => (
        <HStack gap={2} vAlign="center">
          <Avatar name={m.name} size="sm" tooltip={false} status={<StatusDot variant={m.online ? 'success' : 'neutral'} label={seen(m, now)} />} />
          <VStack gap={0}>
            <Text weight="semibold">{m.id === myId ? `${m.name} (you)` : m.name}</Text>
            <Text type="supporting" color="secondary">
              {m.agent} · {seen(m, now)}
            </Text>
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
  const {state, status} = useRoom(config);
  const [view, setView] = useState<View>('crew');
  const [centerTab, setCenterTab] = useState('room');
  const [termTab, setTermTab] = useState('mine');

  useEffect(() => {
    void window.crewsync.config().then(setConfig);
  }, []);

  const startPanel = useResizable({defaultSize: 280, minSize: 200, maxSize: 420, collapsible: true, collapsedSize: 0});
  const endPanel = useResizable({defaultSize: 300, minSize: 220, maxSize: 460, collapsible: true, collapsedSize: 0});
  const bottomPanel = useResizable({defaultSize: 280, minSize: 120, maxSize: Infinity, direction: 'vertical', collapsible: true, collapsedSize: 40});

  const me = config?.identity;
  const online = state?.members.filter(m => m.online).length ?? 0;

  const activity: Array<{id: View; label: string; icon: typeof UserGroupIcon}> = [
    {id: 'crew', label: 'Crew', icon: UserGroupIcon},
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
        (state?.members.length ? (
          <List density="compact">
            {state.members.map(m => (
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
      {view === 'notes' &&
        (state?.notes.length ? (
          <List density="compact">
            {state.notes.map(n => (
              <ListItem key={n.id} label={n.text} description={n.kind} />
            ))}
          </List>
        ) : (
          <Text color="secondary">No shared notes yet.</Text>
        ))}
      {view === 'claims' &&
        (state?.claims.length ? (
          <List density="compact">
            {state.claims.map(c => (
              <ListItem key={c.path} label={c.path} description={state.members.find(m => m.id === c.owner)?.name ?? c.owner} />
            ))}
          </List>
        ) : (
          <Text color="secondary">No files are claimed.</Text>
        ))}
      {view === 'chat' && <Text color="secondary">Room chat arrives in milestone 9.</Text>}
    </VStack>
  );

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
                  <Button label="Settings" tooltip="Settings" isIconOnly variant="ghost" icon={<Icon icon={Cog6ToothIcon} size="md" />} />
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
                        </TabList>
                        <StackItem size="fill" style={styles.center}>
                          {state && state.members.length ? (
                            <Table<Member>
                              data={state.members}
                              columns={crewColumns(me?.id, Date.now())}
                              idKey="id"
                              density="balanced"
                              dividers="rows"
                              verticalAlign="top"
                            />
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
                            <TabList value={termTab} onChange={setTermTab} size="sm" hasDivider={false} style={styles.tabListPadding}>
                              <Tab label={`${me?.name ?? 'You'} · terminal`} value="mine" />
                            </TabList>
                            {config && <Terminal id="mine" />}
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
                              <MetadataListItem label="You">{me ? `${me.name} (${me.agent})` : 'No identity yet'}</MetadataListItem>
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
