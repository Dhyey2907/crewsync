// The small crew window (shown while CrewSync is minimised or in the tray), the question the close button
// asks, and the summary of this project they are both made from.
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Badge} from '@astryxdesign/core/Badge';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {Icon} from '@astryxdesign/core/Icon';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Switch} from '@astryxdesign/core/Switch';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {ArrowsPointingOutIcon, XMarkIcon} from '@heroicons/react/24/outline';
import type {RoomState} from '@crewsync/shared';
import type {CrewLine, Summary} from '../electron/summary';
import type {TrayProject} from '../electron/tray';
import type {LaptopSettings} from '../electron/laptop-settings';
import {aiLine} from './Together';
import {useLaptopSettings} from './Look';

const drag = {WebkitAppRegion: 'drag'} as CSSProperties;
const noDrag = {WebkitAppRegion: 'no-drag'} as CSSProperties;

const readKey = (roomId: string) => `crewsync.lastlook.${roomId}`;

/** Chat messages from others since this window was last looked at. */
function useUnread(state: RoomState | null, myId: string | undefined): number {
  const [looking, setLooking] = useState(document.hasFocus());
  useEffect(() => {
    const on = () => setLooking(true);
    const off = () => setLooking(false);
    window.addEventListener('focus', on);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', off);
    };
  }, []);
  // Times come from the relay's clock, so what was read is remembered as the newest message, not "now".
  const newest = state?.chat?.at(-1)?.at ?? 0;
  const roomId = state?.roomId;
  const [readUpTo, setReadUpTo] = useState(0);
  useEffect(() => {
    if (!roomId) return;
    const saved = localStorage.getItem(readKey(roomId));
    // The first time in a room, what was said before counts as read.
    if (looking || saved === null) localStorage.setItem(readKey(roomId), String(newest));
    setReadUpTo(looking || saved === null ? newest : Number(saved));
  }, [roomId, newest, looking]);
  return (state?.chat ?? []).filter(c => c.by !== myId && c.at > readUpTo).length;
}

/** Tells the main process what this project looks like in a few lines. */
export function useSummary(state: RoomState | null, myId: string | undefined, project: string, aiWaiting: string | null) {
  const unread = useUnread(state, myId);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 60_000); // "3 min ago" moves on
    return () => clearInterval(t);
  }, []);
  const summary = useMemo<Summary>(() => {
    const now = Date.now();
    const crew: CrewLine[] = (state?.members ?? [])
      .filter(m => !m.hasLeft)
      .map(m => {
        const ai = aiLine(m, now);
        return {id: m.id, name: m.name, you: m.id === myId, online: m.online, line: ai?.text ?? (m.online ? (m.task ?? 'Nothing right now') : 'Offline'), tone: ai?.tone ?? 'neutral'};
      })
      .sort((a, b) => Number(b.online) - Number(a.online));
    const open = (state?.handoffs ?? []).filter(h => h.to === myId && h.status === 'open');
    const name = (id: string) => state?.members.find(m => m.id === id)?.name ?? 'Someone';
    const needsYou = [...(aiWaiting ? [`Your AI is waiting for your OK: ${aiWaiting}`] : []), ...open.map(h => `${name(h.from)} handed you: ${h.task}`)];
    return {project, inRoom: !!state, crew, needsYou, unread};
  }, [state, myId, project, aiWaiting, unread, tick]);
  const text = JSON.stringify(summary);
  const last = useRef('');
  useEffect(() => {
    if (!project || last.current === text) return;
    last.current = text;
    window.crewsync.tray.summary(JSON.parse(text) as Summary);
  }, [text, project]);
}

export function MiniCrew() {
  const [projects, setProjects] = useState<TrayProject[]>([]);
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    void window.crewsync.tray.view().then(setProjects);
    return window.crewsync.tray.onMini(setProjects);
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => window.crewsync.tray.height(el.scrollHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <StackItem style={{height: '100vh', overflow: 'auto'}}>
      <VStack ref={box} gap={2} padding={3}>
        {projects.map((p, i) => (
          <VStack key={p.key} gap={2}>
            {i > 0 && <Divider />}
            <HStack gap={2} vAlign="center" style={drag}>
              <Heading level={5} accessibilityLevel={2}>
                {p.summary.project}
              </Heading>
              {p.summary.unread > 0 && <Badge label={String(p.summary.unread)} />}
              <StackItem size="fill" />
              <HStack gap={0} style={noDrag}>
                <Button label={`Open ${p.summary.project}`} tooltip="Open" isIconOnly size="sm" variant="ghost" icon={<Icon icon={ArrowsPointingOutIcon} size="sm" />} onClick={() => window.crewsync.tray.open(p.key)} />
                {i === 0 && <Button label="Put this away" tooltip="Put away until next time" isIconOnly size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} size="sm" />} onClick={() => window.crewsync.tray.away()} />}
              </HStack>
            </HStack>
            {p.summary.needsYou.map(n => (
              <HStack key={n} gap={2} vAlign="center">
                <StatusDot variant="warning" label="Needs you" />
                <StackItem size="fill">
                  <Text type="supporting" weight="semibold">
                    {n}
                  </Text>
                </StackItem>
              </HStack>
            ))}
            {p.summary.crew.map(c => (
              <HStack key={c.id} gap={2} vAlign="center">
                <Avatar name={c.name} size="sm" tooltip={false} status={<StatusDot variant={c.online ? 'success' : 'neutral'} label={c.online ? 'Online' : 'Offline'} />} />
                <StackItem size="fill">
                  <VStack gap={0}>
                    <Text type="supporting" weight="semibold">
                      {c.you ? `${c.name} (you)` : c.name}
                    </Text>
                    <Text type="supporting" color="secondary" maxLines={2}>
                      {c.line}
                    </Text>
                  </VStack>
                </StackItem>
              </HStack>
            ))}
            {!p.summary.inRoom && (
              <Text type="supporting" color="secondary">
                Not connected to a room
              </Text>
            )}
          </VStack>
        ))}
      </VStack>
    </StackItem>
  );
}

/** What the close button asks, until the person says "always do this". */
export function CloseDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [remember, setRemember] = useState(false);
  useEffect(() => window.crewsync.tray.onCloseAsked(() => setIsOpen(true)), []);
  const pick = (choice: 'tray' | 'quit') => {
    setIsOpen(false);
    void window.crewsync.tray.close(choice, remember);
  };
  return (
    <Dialog isOpen={isOpen} onOpenChange={setIsOpen} width={460} padding={6}>
      <VStack gap={4}>
        <Heading level={3}>Keep CrewSync running?</Heading>
        <Text>
          In the tray, by the clock, your terminal and your AI keep working and your crew still sees you online. Quitting closes this
          project's terminal and stops an AI that is working. A new version, if one is ready, installs when you quit.
        </Text>
        <CheckboxInput label="Always do this when I close the window" value={remember} onChange={setRemember} />
        <HStack gap={2} wrap="wrap">
          <Button label="Keep running in the tray" variant="primary" onClick={() => pick('tray')} />
          <Button label="Quit" onClick={() => pick('quit')} />
          <Button label="Cancel" variant="ghost" onClick={() => setIsOpen(false)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

export function TraySettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Selector
        label="When I close the window"
        value={s.onClose}
        onChange={v => v && change({onClose: v as LaptopSettings['onClose']})}
        options={[
          {value: 'ask', label: 'Ask me'},
          {value: 'tray', label: 'Keep running in the tray'},
          {value: 'quit', label: 'Quit'},
        ]}
      />
      <Switch
        label="Small crew window when minimised"
        description="Stays on top of other windows and shows who's online, what each AI is doing, and when something needs you."
        value={s.mini}
        onChange={v => change({mini: v})}
      />
    </VStack>
  );
}
