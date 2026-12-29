// "My list": a to-do list only you see. Kept on this laptop for each project; a click puts an item on the board.
import {useEffect, useState} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {TextInput} from '@astryxdesign/core/TextInput';
import {type ClientMessage} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {useMarked} from './jump';

export type Todo = {id: string; text: string; at: number; done?: boolean};
const LIMIT = 200;
const key = (roomId: string) => `crewsync.todo.${roomId}`;
export function readTodos(roomId: string): Todo[] {
  try {
    const all = JSON.parse(localStorage.getItem(key(roomId)) ?? '[]') as Todo[];
    return Array.isArray(all) ? all.filter(t => typeof t?.id === 'string' && typeof t.text === 'string') : [];
  } catch {
    return [];
  }
}

export default function MyList({roomId, canSend, send}: {roomId: string; canSend: boolean; send: (m: ClientMessage) => boolean}) {
  const [list, setList] = useState(() => readTodos(roomId));
  const [text, setText] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const marked = useMarked('todo');
  useEffect(() => setList(readTodos(roomId)), [roomId]);
  const change = (f: (l: Todo[]) => Todo[]) => {
    const next = f(readTodos(roomId)).slice(-LIMIT);
    localStorage.setItem(key(roomId), JSON.stringify(next));
    setList(next);
  };
  const add = () => {
    if (!text.trim()) return;
    change(l => [...l, {id: crypto.randomUUID(), text: text.trim().slice(0, 200), at: Date.now()}]);
    setText('');
  };
  const toBoard = (t: Todo) => {
    const secret = looksSecret(t.text);
    if (secret) return setSaid(`Not shared: that looks like ${secret}.`);
    if (!send({type: 'board_add', title: t.text, kind: 'task'})) return;
    change(l => l.filter(x => x.id !== t.id));
    setSaid(`"${t.text}" is on the board now.`);
  };
  const shown = [...list].sort((a, b) => Number(!!a.done) - Number(!!b.done) || a.at - b.at);
  const done = list.filter(t => t.done).length;
  return (
    <VStack gap={4} style={{maxWidth: 720}}>
      <Text color="secondary">Only you see this list. It stays on this laptop until you put something on the board.</Text>
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <TextInput label="Add to my list" value={text} onChange={setText} onEnter={add} />
        </StackItem>
        <Button label="Add" isDisabled={!text.trim()} onClick={add} />
      </HStack>
      {said && <Text type="supporting" color="secondary">{said}</Text>}
      {!list.length && <Text color="secondary">Nothing here yet.</Text>}
      <VStack gap={2}>
        {shown.map(t => (
          <HStack key={t.id} id={`todo-${t.id}`} gap={2} vAlign="center" style={marked === t.id ? {background: 'var(--color-accent-muted)', borderRadius: 'var(--radius-inner)'} : undefined}>
            <StackItem size="fill" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
              <CheckboxInput label={t.text} value={!!t.done} onChange={v => change(l => l.map(x => (x.id === t.id ? {...x, done: v} : x)))} />
            </StackItem>
            {!t.done && <Button label={`Put "${t.text}" on the board`} size="sm" variant="ghost" isDisabled={!canSend} onClick={() => toBoard(t)}>Put on the board</Button>}
            <Button label={`Remove "${t.text}"`} size="sm" variant="ghost" onClick={() => change(l => l.filter(x => x.id !== t.id))}>Remove</Button>
          </HStack>
        ))}
      </VStack>
      {done > 0 && (
        <HStack>
          <Button label="Clear what is done" size="sm" onClick={() => change(l => l.filter(t => !t.done))} />
        </HStack>
      )}
    </VStack>
  );
}
