// The project name in the top bar: switch between open projects, open another, and see what is new elsewhere.
import {useEffect, useState} from 'react';
import {HStack} from '@astryxdesign/core/Layout';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Switch} from '@astryxdesign/core/Switch';
import type {ProjectsView} from '../electron/projects';
import {useLaptopSettings} from './Look';

export function useProjects(): ProjectsView {
  const [v, setV] = useState<ProjectsView>({open: [], recent: [], spentElsewhere: 0});
  useEffect(() => {
    void window.crewsync.projects.view().then(setV);
    return window.crewsync.projects.onChanged(setV);
  }, []);
  return v;
}

export function ProjectMenu({name, projects, onOpen}: {name: string; projects: ProjectsView; onOpen: () => void}) {
  const others = projects.open.filter(p => !p.here);
  const unread = others.reduce((n, p) => n + p.summary.unread, 0);
  const needs = others.filter(p => p.summary.needsYou.length);
  return (
    <HStack gap={1.5} vAlign="center">
      <Button label={name} size="sm" variant="ghost" tooltip="All your projects" onClick={onOpen} />
      {needs.length > 0 && <StatusDot variant="warning" label={`${needs.map(p => p.summary.project).join(', ')} needs you`} />}
      {unread > 0 && <Badge label={String(unread)} />}
    </HStack>
  );
}

export function ProjectSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <Switch
      label="Several projects at once"
      description="Each project opens in its own window, with its own terminal and room. Off: opening another project closes this one first."
      value={s.severalProjects}
      onChange={v => change({severalProjects: v})}
    />
  );
}
