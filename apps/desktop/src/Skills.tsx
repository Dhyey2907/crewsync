// Shared skills: how this crew does something, step by step. One AI is taught it, every AI in the room can look it up.
import {useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {List, ListItem} from '@astryxdesign/core/List';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {SKILL_TEXT, type ClientMessage, type RoomState, type Skill} from '@crewsync/shared';
import {looksSecret} from './secretCheck';

export default function SkillsPanel({state, myId, canSend, send}: {state: RoomState; myId: string; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [open, setOpen] = useState<Partial<Skill> | null>(null);
  const skills = [...(state.extras?.skills ?? [])].sort((a, b) => b.at - a.at);
  const mayChange = (s: Partial<Skill>) => !s.id || s.by === myId || state.host === myId;
  const secret = open && looksSecret(`${open.title ?? ''}\n${open.text ?? ''}`);
  const name = (id: string) => (id === myId ? 'you' : (state.members.find(m => m.id === id)?.name ?? 'someone who left'));
  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center">
        <StackItem size="fill">
          <Text color="secondary">Teach one AI how you do something and every AI in the room can look it up. You can also tell your AI: share this as a skill.</Text>
        </StackItem>
        <Button style={{flexShrink: 0}} label="Write a skill" size="sm" variant="primary" isDisabled={!canSend} onClick={() => setOpen({title: '', text: ''})} />
      </HStack>
      {!skills.length && <Text color="secondary">No skills yet. Good first ones: how to release, how to name things, how to add a page.</Text>}
      {skills.length > 0 && (
        <List hasDividers>
          {skills.map(s => (
            <ListItem
              key={s.id}
              label={<Text weight="semibold">{s.title}</Text>}
              description={
                <Text type="supporting" color="secondary" maxLines={2}>
                  {`Shared by ${name(s.by)}. ${s.text}`}
                </Text>
              }
              endContent={
                <HStack gap={2}>
                  <Button label={mayChange(s) ? 'Edit' : 'Read'} size="sm" onClick={() => setOpen(s)} />
                  {mayChange(s) && <Button label="Remove" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'skill_remove', id: s.id})} />}
                </HStack>
              }
            />
          ))}
        </List>
      )}
      <Dialog isOpen={!!open} onOpenChange={v => !v && setOpen(null)} width={600} padding={6} purpose="form">
        {open && (
          <VStack gap={4}>
            <Heading level={3}>{open.id ? open.title : 'Write a skill'}</Heading>
            {mayChange(open) ? (
              <>
                <TextInput label="Name" value={open.title ?? ''} onChange={title => setOpen({...open, title: title.slice(0, 80)})} />
                <TextArea label="When to use it, and the steps" value={open.text ?? ''} onChange={text => setOpen({...open, text: text.slice(0, SKILL_TEXT)})} rows={10} />
                {secret && <Text color="secondary">{`This looks like it has ${secret} in it. Take that out first: everyone in the room can read it.`}</Text>}
              </>
            ) : (
              <Text style={{whiteSpace: 'pre-wrap'}}>{open.text}</Text>
            )}
            <HStack gap={2} hAlign="end">
              <Button label={mayChange(open) ? 'Cancel' : 'Close'} variant="ghost" onClick={() => setOpen(null)} />
              {mayChange(open) && (
                <Button
                  label="Share with the room"
                  variant="primary"
                  isDisabled={!canSend || !!secret || !open.title?.trim() || !open.text?.trim()}
                  onClick={() => send({type: 'skill_save', title: open.title!, text: open.text!, ...(open.id ? {id: open.id} : {})}) && setOpen(null)}
                />
              )}
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
