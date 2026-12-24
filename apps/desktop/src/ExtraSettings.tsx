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
  ['planCheck', "Check my AI's plans first", 'Your AI posts a plan and changes no files until a teammate says yes, or you do.'],
  ['relayRace', 'Pass work on near the limit', "Watches your AI's plan limits on this laptop and offers to hand its work to a friend at 90%. Works the next time your AI starts."],
  ['raceAuto', 'Pass it on without asking', 'Hands the work to a friend who is online by itself. Needs the switch above.'],
  ['watching', 'Tell me when', 'You or your AI can wait for a task, a file or a person.'],
  ['smallLane', 'Small fixes', 'A quick line on the board for tiny fixes, for whichever AI is free.'],
  ['riskyWarning', 'Explain risky commands', 'Before your AI runs something that can delete work or reach the internet, it says what could go wrong and asks you, every time.'],
  ['practice', 'Practice mode', 'Your AI works on a copy until you accept what it did.'],
];
const SEE: Item[] = [
  ['explore', 'Explore', 'The project map, the tour for new friends, files that break often, and the timelapse.'],
  ['why', '"Why is this here?"', 'Remembers on this laptop which request led to which lines.'],
  ['told', 'Changes in plain words', 'Your AI tells the room what it changed, without code words.'],
  ['teachMe', 'Explain it to me', 'Your AI explains any change at the level you pick.'],
  ['whatIf', '"What if I change this?"', 'Shows on the map what leans on a file before you change it.'],
  ['unused', 'Unused files', 'Points at files nothing in the project mentions.'],
  ['searchFiles', 'Search in files too', "The search box also looks inside the project's files, on this laptop only."],
  ['projectPage', 'Project page', 'Makes one file that shows what you built and who made it.'],
];
const TOGETHER: Item[] = [
  ['todo', 'My list', 'A to-do list only you see, for each project.'],
  ['templates', 'Templates', 'Start new projects from one you finished, and send it to friends.'],
  ['calls', 'Calls and screen sharing', 'Voice and a window or screen you pick, straight between your laptops. Never on by itself.'],
  ['drawing', 'Drawing board', 'Everyone sketches on it and your AI can look at it.'],
  ['shelf', 'Image shelf', 'Logos and pictures every AI in the room can use.'],
  ['previewLink', 'Preview link', 'A public address for your running app, only while you keep it on.'],
  ['devices', 'Phone and tablet preview', 'Your app in several sizes next to each other.'],
  ['lookCheck', 'Look check', 'Your AI goes through the app and says what looks broken.'],
];
const APP: Item[] = [
  ['errorCatcher', 'Error catcher', 'Collects errors your running app reports, so you can fix them or put them on the board.'],
  ['autoBugs', 'Put errors on the board by itself', 'Each new error becomes a bug everyone in the room sees. Needs the switch above.'],
  ['linkCheck', 'Broken link finder', 'Follows every link and picture in your running app when you ask for it.'],
  ['textEdit', 'Change words by clicking them', 'Type new words right in your running app and save them in the code.'],
  ['tuner', 'Colours and fonts', 'Try other colours, sizes and fonts on your running app and keep what you like.'],
  ['demoVideo', 'Demo video', 'Records your running app with a title and captions.'],
  ['slowNet', 'Slow internet', 'Shows how your app feels with a bad connection.'],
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
export const AppToolSettings = () => <Switches items={APP} />;
