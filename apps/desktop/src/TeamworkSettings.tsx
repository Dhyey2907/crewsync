// The switches for pipelines, expert questions, summaries, models, cost guesses and prompts.
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {MODELS, type ModelName, type TeamworkSettings as Settings} from '@crewsync/shared';
import type {CrewsyncConfig} from '../electron/preload';

/** Missing settings mean the default: on for what only shows things, off for what uses your account. */
export const isOn = (t: Settings | undefined, k: 'pipelines' | 'ask' | 'prompts' | 'catchUp' | 'leaving' | 'costs') => t?.[k] !== false;

export default function TeamworkSettings({config, onChanged}: {config: CrewsyncConfig; onChanged: () => void}) {
  const room = config.room;
  if (!room) return null;
  const t = room.teamwork;
  const set = (c: Settings) => void window.crewsync.teamwork.set(c).then(onChanged);
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Working together
      </Text>
      <Switch
        label="Let teammates ask my AI questions"
        description="Your AI answers from copies of your project files that could be shared anyway. It only reads: no changes, no commands. It uses your account, at most 5 an hour together with tasks from teammates. The room sees the answers. Off by default."
        value={!!t?.answers}
        isDisabled={room.sharing === false}
        onChange={v => set({answers: v})}
      />
      {t?.answers && (
        <Selector
          label="Model for answers"
          value={t.answersModel ?? ''}
          onChange={v => set({answersModel: (v || undefined) as ModelName | undefined})}
          options={[{value: '', label: 'My usual model'}, ...MODELS.map(m => ({value: m.id as string, label: m.label, description: m.hint}))]}
        />
      )}
      {t?.answers && !room.autoWork && (
        <Selector
          label="Daily limit for answers"
          description="Once your AI has used this much today, questions are turned down."
          value={String(room.autoWorkLimit ?? 0)}
          onChange={v => void window.crewsync.setAutoWorkLimit(Number(v ?? 0)).then(onChanged)}
          options={[{value: '0', label: 'No limit'}, ...[1, 3, 5, 10].map(n => ({value: String(n), label: `$${n} a day`}))]}
        />
      )}
      <CheckboxList
        label="Models teammates may suggest"
        description="A task can come with a suggested model. Only the ones you tick are used without asking you. None by default: your usual model is used."
        value={t?.models ?? []}
        onChange={v => set({models: v as ModelName[]})}
      >
        {MODELS.map(m => (
          <CheckboxListItem key={m.id} value={m.id} label={m.label} description={m.hint} />
        ))}
      </CheckboxList>
      <Switch label="Pipelines" description="Show pipelines in the Teamwork tab. A step only starts by itself if teammates' AIs may give your AI work." value={isOn(t, 'pipelines')} onChange={v => set({pipelines: v})} />
      <Switch label="Ask the expert" description="Show the page where you ask a teammate's AI." value={isOn(t, 'ask')} onChange={v => set({ask: v})} />
      <Switch label="Shared prompts" description="Show the room's prompt library." value={isOn(t, 'prompts')} onChange={v => set({prompts: v})} />
      <Switch label="Catch me up when I come back" description="After ten minutes away, a short list of what happened. No AI is used." value={isOn(t, 'catchUp')} onChange={v => set({catchUp: v})} />
      <Switch label="Show what people left unfinished" description="When someone leaves or goes offline in the middle of a task. No AI is used." value={isOn(t, 'leaving')} onChange={v => set({leaving: v})} />
      <Switch label="Guess what a task will use" description="Keeps what each of your tasks used, on this laptop only, and shows a rough guess before you start one." value={isOn(t, 'costs')} onChange={v => set({costs: v})} />
    </VStack>
  );
}
