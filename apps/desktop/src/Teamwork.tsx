// The Teamwork tab: pipelines, asking a teammate's AI, and the shared prompts, each behind its own switch.
import {useState} from 'react';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import type {ClientMessage, RoomState, TeamworkSettings} from '@crewsync/shared';
import PipelinesPanel from './Pipelines';
import AskPanel from './AskExpert';
import PromptsPanel from './PromptLibrary';
import {isOn} from './TeamworkSettings';
import type {ToStart} from './StartTask';

const PAGES = [
  {id: 'pipelines', label: 'Pipelines'},
  {id: 'ask', label: 'Ask the expert'},
  {id: 'prompts', label: 'Prompts'},
] as const;
type Page = (typeof PAGES)[number]['id'];

export const hasTeamwork = (t: TeamworkSettings | undefined) => PAGES.some(p => isOn(t, p.id));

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
  const pages = PAGES.filter(p => isOn(props.settings, p.id));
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
    </VStack>
  );
}
