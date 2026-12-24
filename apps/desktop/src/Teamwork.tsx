// The Teamwork tab: pipelines, asking a teammate's AI, and the shared prompts, each behind its own switch.
import {useEffect, useState} from 'react';
import MyList from './MyList';
import {useJump} from './jump';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import type {ClientMessage, RoomState, TeamworkSettings} from '@crewsync/shared';
import PipelinesPanel from './Pipelines';
import AskPanel from './AskExpert';
import PromptsPanel from './PromptLibrary';
import ShelfPanel from './Shelf';
import SkillsPanel from './Skills';
import LendPanel from './Lend';
import {PlansPanel, WaitingPanel, type useWatches} from './Plans';
import {useLaptopSettings} from './Look';
import {isOn} from './TeamworkSettings';
import type {ToStart} from './StartTask';

const PAGES = [
  {id: 'pipelines', label: 'Pipelines'},
  {id: 'ask', label: 'Ask the expert'},
  {id: 'prompts', label: 'Prompts'},
  {id: 'skills', label: 'Skills'},
  {id: 'shelf', label: 'Images'},
  {id: 'lend', label: 'Borrow an AI'},
  {id: 'plans', label: 'Plans'},
  {id: 'waiting', label: 'Tell me when'},
  {id: 'list', label: 'My list'},
] as const;
type Page = (typeof PAGES)[number]['id'];

type Laptop = {planCheck: boolean; skills: boolean; lending: boolean; shelf: boolean; watching: boolean; todo: boolean} | null;
/** Plans show while mine are checked, or when a teammate's plan is there to answer. */
const isShown = (t: TeamworkSettings | undefined, s: Laptop, p: Page, hasPlans: boolean) => (p === 'skills' ? !!s?.skills : p === 'shelf' ? !!s?.shelf : p === 'lend' ? !!s?.lending : p === 'plans' ? !!s?.planCheck || hasPlans : p === 'waiting' ? !!s?.watching : p === 'list' ? !!s?.todo : isOn(t, p));
export const hasTeamwork = (t: TeamworkSettings | undefined, s: Laptop, hasPlans: boolean) => PAGES.some(p => isShown(t, s, p.id, hasPlans));

export default function TeamworkPanel(props: {
  state: RoomState;
  myId: string;
  settings: TeamworkSettings | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
  onStart: (t: ToStart) => void;
  onInserted: () => void;
  watches: ReturnType<typeof useWatches>;
}) {
  const [picked, setPicked] = useState<Page>('pipelines');
  const [laptop] = useLaptopSettings();
  const jump = useJump();
  useEffect(() => {
    if (jump?.kind === 'plan') setPicked('plans');
    if (jump?.kind === 'skill') setPicked('skills');
    if (jump?.kind === 'todo') setPicked('list');
  }, [jump]);
  const pages = PAGES.filter(p => isShown(props.settings, laptop, p.id, !!props.state.extras?.plans?.length));
  const page = pages.some(p => p.id === picked) ? picked : pages[0]?.id;
  if (!page) return null;
  return (
    <VStack gap={4} padding={4}>
      <SegmentedControl label="Teamwork" value={page} onChange={v => setPicked(v as Page)} size="sm">
        {pages.map(p => (
          <SegmentedControlItem key={p.id} value={p.id} label={p.label} />
        ))}
      </SegmentedControl>
      {props.lastError && <Text color="secondary">{props.lastError}</Text>}
      {page === 'pipelines' && <PipelinesPanel {...props} />}
      {page === 'ask' && <AskPanel {...props} />}
      {page === 'prompts' && <PromptsPanel {...props} />}
      {page === 'skills' && <SkillsPanel {...props} />}
      {page === 'shelf' && <ShelfPanel state={props.state} myId={props.myId} canSend={props.canSend} send={props.send} />}
      {page === 'lend' && <LendPanel {...props} />}
      {page === 'plans' && <PlansPanel {...props} />}
      {page === 'waiting' && <WaitingPanel {...props} use={props.watches} />}
      {page === 'list' && <MyList roomId={props.state.roomId} canSend={props.canSend} send={props.send} />}
    </VStack>
  );
}
