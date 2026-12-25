// A part of the settings that folds away, so the list stays short. What you open stays open.
// While you search, every part with a match opens and the rest is hidden.
import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';

const KEY = 'crewsync.open-settings';
const readOpen = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const Query = createContext<{words: string[]; found: (id: string, isHit: boolean) => void}>({words: [], found: () => {}});

export const matches = (text: string, words: string[]) => {
  const low = text.toLowerCase();
  return words.every(w => low.includes(w));
};
/** The words being searched for in the settings; none when nobody searches. */
export const useSettingsWords = () => useContext(Query).words;

/** The search field above a page of settings. */
export function SettingsSearch({children}: {children: ReactNode}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Record<string, boolean>>({});
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = useRef((id: string, isHit: boolean) => setHits(h => (h[id] === isHit ? h : {...h, [id]: isHit}))).current;
  return (
    <Query.Provider value={{words, found}}>
      <VStack gap={6}>
        <TextInput label="Search the settings" isLabelHidden placeholder="Search the settings" size="sm" startIcon="search" hasClear value={query} onChange={setQuery} />
        {words.length > 0 && Object.values(hits).every(h => !h) && <EmptyState isCompact title="No setting matches" description="Try another word, such as sound, colour or terminal." />}
        {children}
      </VStack>
    </Query.Provider>
  );
}

/** Hides what is inside while a search is on and none of its words are in it. */
export function SettingsMatch({id, about = '', children}: {id: string; about?: string; children: ReactNode}) {
  const {words, found} = useContext(Query);
  const box = useRef<HTMLDivElement>(null);
  const [isHit, setIsHit] = useState(true);
  const key = words.join(' ');
  useEffect(() => () => found(id, false), [id, found]);
  useEffect(() => {
    if (!key || !box.current) {
      setIsHit(true);
      return;
    }
    const el = box.current;
    const look = () => {
      const hit = matches(`${about} ${el.textContent ?? ''}`, key.split(' '));
      setIsHit(hit);
      found(id, hit);
    };
    look();
    // Some settings read their values first and appear a moment later.
    const seen = new MutationObserver(look);
    seen.observe(el, {childList: true, subtree: true, characterData: true});
    return () => seen.disconnect();
  }, [key, about, id, found]);
  return (
    <VStack ref={box} gap={0} style={isHit ? undefined : {display: 'none'}}>
      {children}
    </VStack>
  );
}

export default function SettingsSection({id, title, about, children}: {id: string; title: string; about: string; children: ReactNode}) {
  const [isOpen, setIsOpen] = useState(() => readOpen().includes(id));
  const isSearching = useSettingsWords().length > 0;
  const shown = isOpen || isSearching;
  return (
    <SettingsMatch id={id}>
      <Collapsible
        isOpen={shown}
        onOpenChange={open => {
          if (isSearching) return;
          setIsOpen(open);
          const others = readOpen().filter(x => x !== id);
          localStorage.setItem(KEY, JSON.stringify(open ? [...others, id] : others));
        }}
        trigger={
          <VStack gap={0}>
            <Heading level={4}>{title}</Heading>
            <Text type="supporting" color="secondary">
              {about}
            </Text>
          </VStack>
        }>
        {shown && (
          <VStack gap={6} paddingBlockStart={4}>
            {children}
          </VStack>
        )}
      </Collapsible>
    </SettingsMatch>
  );
}
