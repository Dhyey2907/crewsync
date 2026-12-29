// The room's prompt library: prompts that worked, for everyone to reuse. Using one puts it in your AI's input
// box after you have seen all of it. It is never sent by itself.
import CopyButton from './CopyButton';
import {useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {List, ListItem} from '@astryxdesign/core/List';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {type ClientMessage, type RoomState, type SharedPrompt} from '@crewsync/shared';
import {looksSecret} from './secretCheck';

export default function PromptsPanel(props: {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean; onInserted: () => void}) {
  const {state, myId, send} = props;
  const [isAdding, setIsAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [using, setUsing] = useState<SharedPrompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = (id: string) => (id === myId ? 'you' : (state.members.find(m => m.id === id)?.name ?? 'someone'));
  const prompts = [...(state.teamwork?.prompts ?? [])].reverse();
  const secret = looksSecret(`${title}\n${text}`);
  const ai = state.members.find(m => m.id === myId)?.ai;

  const insert = async () => {
    if (ai?.state === 'waiting') return setError('Your AI is waiting for your OK. Answer that first.');
    const r = await window.crewsync.teamwork.insertPrompt('mine', using!.text);
    if (!r.ok) return setError(r.error ?? 'Could not reach your AI');
    setUsing(null);
    props.onInserted();
  };

  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center">
        <StackItem size="fill">
          <Text color="secondary">Prompts that worked, for the whole room. Using one puts it in your AI's input box. You read it and send it yourself.</Text>
        </StackItem>
        <Button style={{flexShrink: 0}} label="Save a prompt" size="sm" variant="primary" isDisabled={!props.canSend} onClick={() => setIsAdding(true)} />
      </HStack>
      {!prompts.length && <Text color="secondary">No prompts yet. Save one that worked well, so nobody has to write it again.</Text>}
      {prompts.length > 0 && (
        <List hasDividers>
          {prompts.map(p => (
            <ListItem
              key={p.id}
              label={<Text weight="semibold">{p.title}</Text>}
              description={
                <Text type="supporting" color="secondary" maxLines={2}>
                  {`Saved by ${name(p.by)}. ${p.text}`}
                </Text>
              }
              endContent={
                <HStack gap={2}>
                  <Button label="Use" size="sm" onClick={() => (setError(null), setUsing(p))} />
                  <CopyButton text={p.text} />
                  {(p.by === myId || state.host === myId) && (
                    <Button label="Remove" size="sm" variant="ghost" isDisabled={!props.canSend} onClick={() => send({type: 'prompt_remove', id: p.id})} />
                  )}
                </HStack>
              }
            />
          ))}
        </List>
      )}
      <Dialog isOpen={isAdding} onOpenChange={setIsAdding} width={560} padding={6} purpose="form">
        <VStack gap={4}>
          <Heading level={3}>Save a prompt</Heading>
          <TextInput label="Name" value={title} onChange={setTitle} />
          <TextArea label="Prompt" value={text} onChange={setText} rows={6} />
          {secret && <Text color="secondary">{`This looks like it contains ${secret}. The library is shared, so leave it out.`}</Text>}
          <HStack gap={2}>
            <Button
              label="Save for the room"
              variant="primary"
              isDisabled={!title.trim() || title.length > 80 || !text.trim() || text.length > 4000 || !!secret}
              onClick={() => {
                if (!send({type: 'prompt_save', title: title.trim(), text: text.trim()})) return;
                setTitle('');
                setText('');
                setIsAdding(false);
              }}
            />
            <Button label="Cancel" variant="ghost" onClick={() => setIsAdding(false)} />
          </HStack>
        </VStack>
      </Dialog>
      <Dialog isOpen={!!using} onOpenChange={o => !o && setUsing(null)} width={600} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>{using?.title ?? ''}</Heading>
          <Text type="supporting" color="secondary">{`Saved by ${using ? name(using.by) : ''}. Read it before you use it. Line breaks become spaces.`}</Text>
          <Text>{using?.text}</Text>
          {error && <Text color="secondary">{error}</Text>}
          <HStack gap={2}>
            <Button label="Put it in my AI's input box" variant="primary" onClick={() => void insert()} />
            <Button label="Cancel" variant="ghost" onClick={() => setUsing(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}
