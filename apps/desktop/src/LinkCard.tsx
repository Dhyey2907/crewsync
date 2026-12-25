// Under a chat message with a link: where it goes and a button that opens it. With link previews switched on
// it also says what the page is called. Nothing is visited while they are off.
import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {firstLink} from './links';
import {useLaptopSettings} from './Look';

export default function LinkCard({text}: {text: string}) {
  const [laptop] = useLaptopSettings();
  const url = firstLink(text);
  const isOn = !!laptop?.linkPreviews && !!url;
  const [seen, setSeen] = useState<{title: string; about: string; site: string} | null>(null);
  useEffect(() => {
    setSeen(null);
    if (!isOn || !url) return;
    let isGone = false;
    void window.crewsync.links.preview(url).then(p => !isGone && setSeen(p));
    return () => void (isGone = true);
  }, [url, isOn]);
  if (!isOn || !url || !seen) return null;
  return (
    <HStack gap={2} vAlign="center" data-link-preview={seen.site} style={{maxWidth: 520, borderInlineStart: '2px solid var(--color-border)', paddingInlineStart: 'var(--spacing-2)'}}>
      <StackItem size="fill">
        <VStack gap={0}>
          <Text type="supporting" color="secondary">{seen.site}</Text>
          <Text weight="semibold" maxLines={2}>{seen.title}</Text>
          {seen.about && <Text type="supporting" color="secondary" maxLines={2}>{seen.about}</Text>}
        </VStack>
      </StackItem>
      <Button label="Open" size="sm" variant="ghost" onClick={() => void window.crewsync.links.open(url)} />
    </HStack>
  );
}
