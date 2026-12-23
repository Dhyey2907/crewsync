// The Git side view, its switches in "Sharing and settings", and the Git line on a person's card.
import {useState} from 'react';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Switch} from '@astryxdesign/core/Switch';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {gitLine, type ClientMessage, type Member, type RoomState} from '@crewsync/shared';
import CommitPanel, {useGitView} from './CommitPanel';
import ChangelogPanel from './ChangelogPanel';
import GitHubPanel from './GitHubPanel';
import {pullOf, useGitHub} from './githubHooks';
import {useGitSettings} from './gitHooks';

type Part = 'commit' | 'changelog' | 'github';

export default function GitPanel(props: {state: RoomState | null; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const {view, refresh} = useGitView();
  const [settings] = useGitSettings();
  const [part, setPart] = useState<Part>('commit');
  if (!settings) return null;
  const parts = ([
    ['commit', 'Commit', settings.commit],
    ['changelog', 'Changelog', settings.changelog],
    ['github', 'GitHub', settings.github],
  ] as Array<[Part, string, boolean]>).filter(p => p[2]);
  if (!parts.length) return <Text color="secondary">Everything here is switched off. You can switch it on in Sharing and settings.</Text>;
  const at = parts.some(p => p[0] === part) ? part : parts[0][0];
  return (
    <VStack gap={3}>
      {parts.length > 1 && (
        <SegmentedControl label="Git" value={at} onChange={v => setPart(v as Part)} size="sm">
          {parts.map(([id, label]) => (
            <SegmentedControlItem key={id} value={id} label={label} />
          ))}
        </SegmentedControl>
      )}
      {at === 'commit' && <CommitPanel view={view} refresh={refresh} settings={settings} />}
      {at === 'changelog' && <ChangelogPanel state={props.state} />}
      {at === 'github' && <GitHubPanel {...props} />}
    </VStack>
  );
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
      <Switch label="Changelog writer" description="Suggests lines for CHANGELOG.md from finished tasks and commits. You see the change before the file is written." value={s.changelog} onChange={v => change({changelog: v})} />
      <Switch
        label="GitHub issues and pull requests"
        description="Uses the GitHub program (gh) and the login you already have on this laptop. Only reads; closing an issue or opening a pull request asks you every time. Off by default."
        value={s.github}
        onChange={v => change({github: v})}
      />
    </VStack>
  );
}

/** "main · 2 files to commit" on a person's card, while they share it. */
export function GitOnCard(props: {member: Member}) {
  const {view} = useGitHub(!!props.member.git);
  if (!props.member.git) return null;
  const pull = view && pullOf(props.member, view.pulls);
  return (
    <Text type="supporting" color="secondary">
      {gitLine(props.member.git)}
      {pull ? ` · pull request #${pull.number}` : ''}
    </Text>
  );
}
