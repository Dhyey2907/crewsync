// The list at the left of the new layout: where you can go, your projects, your crew and the project's tools.
import type {ComponentType, ReactNode, SVGProps} from 'react';
import {SideNav, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Badge} from '@astryxdesign/core/Badge';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import {systemName, type Member, type RoomState} from '@crewsync/shared';
import {CrewAvatar} from './Profile';
import {aiLine} from './Together';

export type NavRow = {id: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>>; count?: number};

/** What a person's AI is up to, in a word or two. */
export function crewWord(m: Member, now: number): string {
  if (!m.online) return 'away';
  const ai = aiLine(m, now);
  return !ai ? 'online' : ai.tone === 'warning' ? 'needs an OK' : ai.tone === 'success' ? 'AI working' : 'online';
}

export default function Sidebar(props: {
  top: ReactNode;
  places: NavRow[];
  tools: NavRow[];
  settings: NavRow[];
  /** What is open now: one place in the middle, and maybe one tool at the right. */
  isOpen: (id: string) => boolean;
  onGo: (id: string) => void;
  projects: Array<{dir: string; name: string; needsYou: boolean; unread: number}>;
  onProject: (dir: string) => void;
  state: RoomState | null;
  members: Member[];
  myId: string | undefined;
  onPerson: () => void;
  status: ReactNode;
}) {
  const now = Date.now();
  const row = (r: NavRow) => (
    <SideNavItem key={r.id} data-tour={r.id} size="sm" label={r.label} icon={r.icon} isSelected={props.isOpen(r.id)} onClick={() => props.onGo(r.id)} endContent={r.count ? <Badge label={String(r.count)} /> : undefined} />
  );
  return (
    <SideNav
      resizable={{defaultWidth: 236, minWidth: 200, maxWidth: 340, autoSaveId: 'crewsync-sidebar'}}
      topContent={props.top}
      footer={
        <VStack gap={1}>
          {props.settings.map(row)}
          {props.status}
        </VStack>
      }
    >
      <SideNavSection title="Go to" isHeaderHidden>
        {props.places.map(row)}
      </SideNavSection>
      {props.projects.length > 0 && (
        <SideNavSection title="Other projects">
          {props.projects.map(p => (
            <SideNavItem
              key={p.dir}
              size="sm"
              label={p.name}
              onClick={() => props.onProject(p.dir)}
              endContent={p.needsYou ? <StatusDot variant="warning" label="Needs you" /> : p.unread ? <Badge label={String(p.unread)} /> : undefined}
            />
          ))}
        </SideNavSection>
      )}
      {props.members.length > 0 && (
        <SideNavSection title="Crew">
          {props.members.map(m => (
            <SideNavItem
              key={m.id}
              size="sm"
              label={m.id === props.myId ? `${m.name} (you)` : m.name}
              icon={<CrewAvatar id={m.id} name={m.name} size="xsm" tooltip={false} />}
              onClick={props.onPerson}
              endContent={
                <HStack gap={1.5} vAlign="center">
                  <Text type="supporting" color="secondary">
                    {[m.id === props.myId ? null : systemName(m.system), crewWord(m, now)].filter(Boolean).join(' · ')}
                  </Text>
                  <StatusDot variant={!m.online ? 'neutral' : crewWord(m, now) === 'needs an OK' ? 'warning' : 'success'} label={m.online ? 'online' : 'offline'} />
                </HStack>
              }
            />
          ))}
        </SideNavSection>
      )}
      <SideNavSection title="Tools">{props.tools.map(row)}</SideNavSection>
    </SideNav>
  );
}
