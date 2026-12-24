// The search box in the top bar: everything in the room and in the project's files, on this laptop only.
import {useEffect, useState} from 'react';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Icon} from '@astryxdesign/core/Icon';
import {TextInput} from '@astryxdesign/core/TextInput';
import {List, ListItem} from '@astryxdesign/core/List';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {DocumentTextIcon, MagnifyingGlassIcon} from '@heroicons/react/24/outline';
import type {Handoff, RoomState} from '@crewsync/shared';
import {HIT_LIMIT, searchRoom, type Hit, type HitKind} from './search';
import {CrewAvatar} from './Profile';
import {usePref} from './chatPrefs';
import {goTo} from './jump';
import {goToLine} from './EditorPane';
import {readTodos} from './MyList';
import {useLaptopSettings} from './Look';
import type {FileHit} from '../electron/find';

const kindLabel: Record<HitKind, string> = {chat: 'Chat', poll: 'Vote', note: 'Note', task: 'Board', handoff: 'Handoff', log: "What's happening", told: 'What changed', plan: 'Plan', skill: 'Skill', todo: 'My list'};
const day = (t: number) => new Date(t).toLocaleString([], {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
const outcome = {open: 'Waiting for an answer', accepted: 'Taken over', declined: 'Turned down or closed'};

export default function RoomSearch({state, myId, onOpen}: {state: RoomState; myId: string; onOpen: ((path: string) => void) | undefined}) {
  const isOn = usePref('search');
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [laptop] = useLaptopSettings();
  const [files, setFiles] = useState<FileHit[]>([]);
  const inFiles = isOpen && !!laptop?.searchFiles;
  useEffect(() => {
    setFiles([]);
    if (!inFiles || query.trim().length < 2) return;
    let isOld = false;
    const t = setTimeout(() => void window.crewsync.explore.find(query).then(h => isOld || setFiles(h)), 250);
    return () => {
      isOld = true;
      clearTimeout(t);
    };
  }, [inFiles, query]);
  if (!isOn) return null;
  const name = (id: string) => (id === myId ? 'You' : (state.members.find(m => m.id === id)?.name ?? id));
  const hits = isOpen ? searchRoom(state, myId, query, laptop?.todo ? readTodos(state.roomId) : []).filter(h => (h.kind === 'told' ? laptop?.told && laptop.explore : h.kind === 'skill' ? laptop?.skills : true)) : [];
  const choose = (h: Hit) => {
    if (h.kind === 'handoff') {
      // Answered handoffs aren't shown anywhere else in the window, so show it here.
      setHandoff(state.handoffs.find(x => x.id === h.id) ?? null);
      return;
    }
    setIsOpen(false);
    goTo({kind: h.kind, id: h.id});
  };
  return (
    <>
      <Button label="Search the room" size="sm" variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} onClick={() => setIsOpen(true)}>
        Search
      </Button>
      <Dialog
        isOpen={isOpen}
        onOpenChange={o => {
          setIsOpen(o);
          if (!o) setHandoff(null);
        }}
        width={620}
        padding={6}
      >
        {handoff ? (
          <VStack gap={4}>
            <Heading level={3}>{handoff.task}</Heading>
            <MetadataList>
              <MetadataListItem label="Handed over">{`${name(handoff.from)} to ${name(handoff.to)}, ${day(handoff.at)}`}</MetadataListItem>
              <MetadataListItem label="Answer">{outcome[handoff.status]}</MetadataListItem>
              <MetadataListItem label="Done">{handoff.done}</MetadataListItem>
              <MetadataListItem label="Next">{handoff.next}</MetadataListItem>
              {handoff.files.length > 0 && <MetadataListItem label="Files">{handoff.files.join(', ')}</MetadataListItem>}
            </MetadataList>
            <HStack gap={2}>
              <Button label="Back to results" onClick={() => setHandoff(null)} />
              <Button label="Close" variant="ghost" onClick={() => (setHandoff(null), setIsOpen(false))} />
            </HStack>
          </VStack>
        ) : (
          <VStack gap={3}>
            <Heading level={3}>{laptop?.searchFiles ? 'Search everything' : 'Search the room'}</Heading>
            <TextInput label="Search" isLabelHidden hasAutoFocus value={query} onChange={setQuery} placeholder={laptop?.searchFiles ? 'Chat, decisions, tasks, what changed, files' : 'Chat, notes, the board, handoffs, what happened'} />
            {!query.trim() ? (
              <Text type="supporting" color="secondary">
                Searches on this laptop only. Nobody sees what you look for.
              </Text>
            ) : hits.length + files.length === 0 ? (
              <Text color="secondary">Nothing found.</Text>
            ) : (
              <List density="compact" hasDividers style={{maxHeight: '55vh', overflowY: 'auto'}}>
                {hits.map(h => (
                  <ListItem
                    key={`${h.kind}-${h.id}`}
                    startContent={<CrewAvatar id={h.by} name={name(h.by)} size="xsm" tooltip={false} />}
                    label={h.text}
                    description={`${kindLabel[h.kind]}${h.isPrivate ? ', private' : ''} · ${name(h.by)} · ${day(h.at)}`}
                    onClick={() => choose(h)}
                  />
                ))}
                {files.map(f => (
                  <ListItem
                    key={`${f.path}:${f.line}`}
                    startContent={<Icon icon={DocumentTextIcon} size="sm" color="secondary" />}
                    label={f.line ? f.text : f.path}
                    description={f.line ? `File · ${f.path}, line ${f.line}` : 'File'}
                    onClick={onOpen && (() => (setIsOpen(false), onOpen(f.path), f.line && goToLine(f.path, f.line)))}
                  />
                ))}
              </List>
            )}
            <HStack gap={2} vAlign="center">
              {hits.length === HIT_LIMIT && (
                <Text type="supporting" color="secondary">
                  Showing the newest {HIT_LIMIT}. Add a word to narrow it down.
                </Text>
              )}
              <StackItem size="fill" />
              <Button label="Close" size="sm" variant="ghost" onClick={() => setIsOpen(false)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </>
  );
}
