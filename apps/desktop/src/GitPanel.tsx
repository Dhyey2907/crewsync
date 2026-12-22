// The Git side view, its switches in "Sharing and settings", and the Git line on a person's card.
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Switch} from '@astryxdesign/core/Switch';
import {gitLine, type Member} from '@crewsync/shared';
import CommitPanel, {useGitView} from './CommitPanel';
import {useGitSettings} from './gitHooks';

export default function GitPanel() {
  const {view, refresh} = useGitView();
  const [settings, change] = useGitSettings();
  if (!settings) return null;
  if (!settings.commit) return <Text color="secondary">Committing from CrewSync is switched off. You can switch it on in Sharing and settings.</Text>;
  return <CommitPanel view={view} refresh={refresh} settings={settings} change={change} />;
}

/** The Git switches, in "Sharing and settings". */
export function GitSwitches(props: {inRoom: boolean}) {
  const [s, change] = useGitSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Git in this project
      </Text>
      <Switch label="Commit and push from CrewSync" description="Shows your changed files with a Commit and a Push button. Nothing is ever committed or pushed by itself." value={s.commit} onChange={v => change({commit: v})} />
      <Switch
        label="Let my AI write commit messages"
        description="When you press the button, your own Claude Code reads the ticked changes and suggests a message. Uses a little of your AI plan each time. Off by default."
        value={s.aiMessages}
        isDisabled={!s.commit}
        onChange={v => change({aiMessages: v})}
      />
      <Switch
        label="Show my crew if my work is committed and pushed"
        description="Your branch name and how many files and commits are waiting, on your card. No file names or messages. Off by default."
        value={s.shareStatus}
        isDisabled={!props.inRoom}
        onChange={v => change({shareStatus: v})}
      />
    </VStack>
  );
}

/** "main · 2 files to commit" on a person's card, while they share it. */
export function GitOnCard(props: {member: Member}) {
  if (!props.member.git) return null;
  return (
    <Text type="supporting" color="secondary">
      {gitLine(props.member.git)}
    </Text>
  );
}
