// One switch for each of the newer features, so everything can be turned off. For this laptop, in every project.
import {VStack} from '@astryxdesign/core/Layout';
import {Switch} from '@astryxdesign/core/Switch';
import type {LaptopSettings} from '../electron/laptop-settings';
import {useLaptopSettings} from './Look';

type Key = {[K in keyof LaptopSettings]: LaptopSettings[K] extends boolean ? K : never}[keyof LaptopSettings];
type Item = [Key, string, string];
const AI: Item[] = [
  ['skills', 'Shared skills', 'What one AI is taught, every AI in the room can look up.'],
  ['lending', 'Borrow an AI', 'Lend yours to a friend for a while. It stays on your laptop and uses your plan. Off: loans you gave stop working too.'],
  ['stuckAlarm', 'Stuck alarm', 'Says so when an AI keeps failing at the same command. Only the start of the command is shared.'],
  ['practice', 'Practice mode', 'Your AI works on a copy until you accept what it did.'],
];
const SEE: Item[] = [
  ['explore', 'Explore', 'The project map, the tour for new friends, files that break often, and the timelapse.'],
  ['why', '"Why is this here?"', 'Remembers on this laptop which request led to which lines.'],
];
const TOGETHER: Item[] = [
  ['calls', 'Calls and screen sharing', 'Voice and a window or screen you pick, straight between your laptops. Never on by itself.'],
  ['drawing', 'Drawing board', 'Everyone sketches on it and your AI can look at it.'],
  ['shelf', 'Image shelf', 'Logos and pictures every AI in the room can use.'],
  ['previewLink', 'Preview link', 'A public address for your running app, only while you keep it on.'],
  ['devices', 'Phone and tablet preview', 'Your app in several sizes next to each other.'],
  ['lookCheck', 'Look check', 'Your AI goes through the app and says what looks broken.'],
];

function Switches({items}: {items: Item[]}) {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      {items.map(([key, label, description]) => (
        <Switch key={key} label={label} description={description} value={s[key]} onChange={v => change({[key]: v})} />
      ))}
    </VStack>
  );
}
export const AiExtraSettings = () => <Switches items={AI} />;
export const SeeSettings = () => <Switches items={SEE} />;
export const TogetherSettings = () => <Switches items={TOGETHER} />;
