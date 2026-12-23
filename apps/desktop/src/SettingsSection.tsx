// A part of "Sharing and settings" that folds away, so the list stays short. What you open stays open.
import {useState, type ReactNode} from 'react';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';

const KEY = 'crewsync.open-settings';
const readOpen = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export default function SettingsSection({id, title, about, children}: {id: string; title: string; about: string; children: ReactNode}) {
  const [isOpen, setIsOpen] = useState(() => readOpen().includes(id));
  return (
    <Collapsible
      isOpen={isOpen}
      onOpenChange={open => {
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
      {isOpen && (
        <VStack gap={6} paddingBlockStart={4}>
          {children}
        </VStack>
      )}
    </Collapsible>
  );
}
