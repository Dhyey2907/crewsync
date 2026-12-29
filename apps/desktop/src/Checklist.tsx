// The small steps of a board task: tick them off, add one, take one out.
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Icon} from '@astryxdesign/core/Icon';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {XMarkIcon} from '@heroicons/react/24/outline';
import {CHECK_CHARS, CHECK_LIMIT, type BoardTask, type ClientMessage} from '@crewsync/shared';
import {looksSecret} from './secretCheck';

/** One step per line; a pasted list may keep its dashes and boxes. */
export const stepsFrom = (text: string): string[] =>
  text.split(/\r?\n/).map(l => l.replace(/^\s*(?:[-*]\s+)?(?:\[[ x]?\]\s*)?/i, '').trim().slice(0, CHECK_CHARS)).filter(Boolean).slice(0, CHECK_LIMIT);

export default function Checklist({task, canSend, canRemove, send, nameOf}: {task: BoardTask; canSend: boolean; canRemove: boolean; send: (m: ClientMessage) => boolean; nameOf: (id: string) => string}) {
  const [isAdding, setIsAdding] = useState(false);
  const [text, setText] = useState('');
  const checks = task.checks ?? [];
  const isDone = task.status === 'done';
  if (!checks.length && isDone) return null;
  const secret = looksSecret(text);
  const add = () => {
    const texts = stepsFrom(text);
    if (!texts.length || secret || !canSend) return;
    if (send({type: 'board_check_add', id: task.id, texts})) setText('');
  };
  return (
    <VStack gap={1}>
      {checks.length > 0 && <Text type="supporting" color="secondary">{`${checks.filter(c => c.done).length} of ${checks.length} steps done`}</Text>}
      {checks.map(c => (
        <HStack key={c.id} gap={1} vAlign="start">
          <StackItem size="fill">
            <CheckboxInput size="sm" label={c.text} description={c.done && c.by ? nameOf(c.by) : undefined} value={c.done} isDisabled={!canSend || isDone} onChange={v => send({type: 'board_check', id: task.id, item: c.id, done: v === true})} />
          </StackItem>
          {canRemove && !isDone && (
            <Button label={`Remove step: ${c.text}`} tooltip="Remove step" isIconOnly size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} size="sm" />} isDisabled={!canSend} onClick={() => send({type: 'board_check_remove', id: task.id, item: c.id})} />
          )}
        </HStack>
      ))}
      {!isDone && checks.length < CHECK_LIMIT && (isAdding ? (
        <TextInput
          label="New step"
          isLabelHidden
          size="sm"
          hasAutoFocus
          placeholder="Type a step and press Enter"
          description={secret ? `That looks like ${secret}. Leave it out.` : undefined}
          value={text}
          onChange={setText}
          onEnter={add}
          onKeyDown={e => e.key === 'Escape' && (setIsAdding(false), setText(''))}
        />
      ) : (
        <HStack>
          <Button label="Add a step" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => setIsAdding(true)} />
        </HStack>
      ))}
    </VStack>
  );
}
