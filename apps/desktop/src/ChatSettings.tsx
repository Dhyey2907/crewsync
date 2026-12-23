// The switches for the chat features, under Sharing and settings.
import {VStack} from '@astryxdesign/core/Layout';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {setPref, usePref, type ChatPref} from './chatPrefs';

const switches: Array<{pref: ChatPref; label: string; description: string}> = [
  {pref: 'reactions', label: 'Reactions and threads', description: 'Off: reactions are hidden and replies show in the main chat.'},
  {pref: 'polls', label: 'Pinned messages and votes', description: 'Off: both are hidden for you.'},
  {pref: 'mentions', label: 'Tell me when someone mentions me', description: 'A desktop notice when a message or note has @ and your name, even when CrewSync is in the background.'},
  {pref: 'profiles', label: "Show my crew's photos and statuses", description: 'Off: initials only. Your own are only shared if you set them, on your card.'},
  {pref: 'search', label: 'Search the room', description: 'The search button in the top bar. It searches on this laptop only.'},
];

function PrefSwitch({pref, label, description}: (typeof switches)[number]) {
  return <Switch label={label} description={description} value={usePref(pref)} onChange={v => setPref(pref, v)} />;
}

export default function ChatSettings() {
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Chat and people, for you on this laptop
      </Text>
      {switches.map(s => (
        <PrefSwitch key={s.pref} {...s} />
      ))}
    </VStack>
  );
}
