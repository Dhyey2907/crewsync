// "@Ben" in chat and notes: marked in the text, offered while typing, and a desktop notice for Ben.
import {useEffect, type ReactNode} from 'react';
import {HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {mentionsIn, newMentions, type MentionItem, type MentionMark, type Member, type RoomState} from '@crewsync/shared';
import {prefOn} from './chatPrefs';
import {goTo} from './jump';

/** Text from the room with the people it names in bold. Always shown as text. */
export function MentionText({text, members, myId}: {text: string; members: Member[]; myId?: string}) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of mentionsIn(text, members)) {
    parts.push(text.slice(at, m.start));
    parts.push(
      <Text key={m.start} weight="semibold" color={myId && m.ids.includes(myId) ? 'accent' : undefined}>
        {text.slice(m.start, m.end)}
      </Text>,
    );
    at = m.end;
  }
  return <Text style={{whiteSpace: 'pre-wrap'}}>{[...parts, text.slice(at)]}</Text>;
}

/** While you type "@be", the people it could be. Choosing one finishes the name. */
export function MentionPicker({draft, setDraft, members, myId, withAi}: {draft: string; setDraft: (t: string) => void; members: Member[]; myId?: string; withAi?: boolean}) {
  const typed = draft.match(/(?:^|[^\p{L}\p{N}_.])[@＠]([^\s@＠]*)$/u);
  if (!typed) return null;
  const start = typed[1].toLowerCase();
  const fits = members.filter(m => m.id !== myId && !m.hasLeft && m.name.toLowerCase().startsWith(start)).slice(0, 4);
  if (!fits.length) return null;
  return (
    <HStack gap={1} wrap="wrap" vAlign="center">
      <Text type="supporting" color="secondary">
        Mention
      </Text>
      {/^\s*[@＠][^\s@＠]*$/u.test(draft) &&
        withAi &&
        fits.slice(0, 3).map(m => <Button key={`${m.id}-ai`} label={`@${m.name}'s AI`} size="sm" onClick={() => setDraft(`@${m.name}'s AI `)} />)}
      {fits.map(m => (
        <Button key={m.id} label={`@${m.name}`} size="sm" onClick={() => setDraft(`${draft.slice(0, draft.length - typed[1].length)}${m.name} `)} />
      ))}
    </HStack>
  );
}

const markKey = (roomId: string) => `crewsync.mentions.${roomId}`;
function readMark(roomId: string): MentionMark | null {
  try {
    return JSON.parse(localStorage.getItem(markKey(roomId)) ?? 'null') as MentionMark | null;
  } catch {
    return null;
  }
}

function notify(title: string, body: string, target: MentionItem) {
  try {
    const n = new Notification(title, {body});
    n.onclick = () => {
      window.crewsync.focusWindow();
      goTo({kind: target.kind, id: target.id});
    };
  } catch {
    // notices not available
  }
}

/** A desktop notice when someone names you, also for what was written while you were away. */
export function useMentionNotices(state: RoomState | null, myId: string | undefined) {
  useEffect(() => {
    if (!state || !myId) return;
    const old = readMark(state.roomId);
    const {items, mark} = newMentions(state, myId, old);
    if (!old || old.since !== mark.since || old.seen.length !== mark.seen.length) localStorage.setItem(markKey(state.roomId), JSON.stringify(mark));
    if (!items.length || !prefOn('mentions')) return;
    const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'A teammate';
    const last = items.at(-1)!;
    if (items.length > 3) {
      const who = [...new Set(items.map(i => name(i.by)))].join(', ');
      notify(`You were mentioned ${items.length} times`, `By ${who}. The latest: ${last.text.slice(0, 120)}`, last);
      return;
    }
    for (const i of items) {
      const where = i.kind === 'note' ? 'in a note' : i.isPrivate ? 'in a private message' : 'in chat';
      notify(`${name(i.by)}${i.ai ? "'s AI" : ''} mentioned you ${where}`, i.text.slice(0, 160), i);
    }
  }, [state, myId]);
}
