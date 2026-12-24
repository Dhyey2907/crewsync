// "Why is this here?" for one line: what you asked your AI for, and who saved it in Git. What teammates ask their
// AIs stays on their laptops, so for their lines you can ask their AI.
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import {looksSecret, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {Why} from '../electron/explore';

type Reason = Why & {line: number; text: string};
const day = (at: number) => new Date(at).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});

export function WhyDialog({reason: r, path, state, myId, send, onClose}: {reason: Reason | null; path: string; state: RoomState | null; myId: string | undefined; send: (m: ClientMessage) => boolean; onClose: () => void}) {
  const others = (state?.members ?? []).filter(m => m.id !== myId && !m.hasLeft && m.online);
  // Whoever saved it first, if they are here; otherwise anyone can be asked.
  const them = [...others].sort((a, b) => Number(b.name === r?.by) - Number(a.name === r?.by)).slice(0, 2);
  const ask = (id: string) => {
    const line = r!.text.trim().slice(0, 200);
    send({type: 'chat', forAi: id, text: `Why is line ${r!.line} in ${path} there${looksSecret(line) ? '' : `: "${line}"`}? Say who asked for it and what for, if you know.`});
    onClose();
  };
  return (
    <Dialog isOpen={!!r} onOpenChange={o => !o && onClose()} width={620} padding={6}>
      {r && (
        <VStack gap={4}>
          <Heading level={3}>{`Line ${r.line} of ${path}`}</Heading>
          {r.text.trim() && <CodeBlock code={r.text.trim()} hasLineNumbers={false} />}
          {r.askedAt && (
            <VStack gap={1}>
              <Text weight="semibold">{r.asked ? 'You asked your AI' : 'Your AI wrote it'}</Text>
              {r.asked && <Text style={{whiteSpace: 'pre-wrap'}}>{r.asked}</Text>}
              <Text type="supporting" color="secondary">{day(r.askedAt)}</Text>
            </VStack>
          )}
          {r.isSaved ? (
            <VStack gap={1}>
              <Text weight="semibold">{`Saved in Git by ${r.by}`}</Text>
              <Text>{r.commit}</Text>
              <Text type="supporting" color="secondary">{day(r.at!)}</Text>
            </VStack>
          ) : (
            <Text color="secondary">{r.askedAt ? 'Not in Git yet.' : 'Nothing is known about this line: it is not in Git yet, and your AI did not write it since this was switched on.'}</Text>
          )}
          <HStack gap={2} wrap="wrap">
            {!r.askedAt && them.map(m => <Button key={m.id} label={`Ask ${m.name}'s AI`} size="sm" onClick={() => ask(m.id)} />)}
            <Button label="Close" size="sm" variant="ghost" onClick={onClose} />
          </HStack>
        </VStack>
      )}
    </Dialog>
  );
}
