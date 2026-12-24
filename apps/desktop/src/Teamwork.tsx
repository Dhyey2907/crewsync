// The Teamwork tab: pipelines, asking a teammate's AI, and the shared prompts, each behind its own switch.
import {useState} from 'react';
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
] as const;
type Page = (typeof PAGES)[number]['id'];

type Laptop = {skills: boolean; lending: boolean; shelf: boolean} | null;
const isShown = (t: TeamworkSettings | undefined, s: Laptop, p: Page) => (p === 'skills' ? !!s?.skills : p === 'shelf' ? !!s?.shelf : p === 'lend' ? !!s?.lending : isOn(t, p));
export const hasTeamwork = (t: TeamworkSettings | undefined, s: Laptop) => PAGES.some(p => isShown(t, s, p.id));

export default function TeamworkPanel(props: {
  state: RoomState;
  myId: string;
  settings: TeamworkSettings | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  lastError: string | null;
  onStart: (t: ToStart) => void;
  onInserted: () => void;
}) {
  const [picked, setPicked] = useState<Page>('pipelines');
  const [laptop] = useLaptopSettings();
  const pages = PAGES.filter(p => isShown(props.settings, laptop, p.id));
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
    </VStack>
  );
}
