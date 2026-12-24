// Extras for your running app, in the Browser panel: phone and tablet side by side, a look check by your AI, and a
// public link for someone without CrewSync.
import {useEffect, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import type {BrowserState} from '../electron/browser';
import type {LinkView} from '../electron/public-link';
import {useLaptopSettings} from './Look';

function useLink(): LinkView | null {
  const [v, set] = useState<LinkView | null>(null);
  useEffect(() => {
    void window.crewsync.publicLink.get().then(set);
    return window.crewsync.publicLink.onChange(set);
  }, []);
  return v;
}

export function AppExtras({view, say, onAi, tools}: {view: BrowserState | null; say: (text: string | null) => void; onAi: (text: string) => void; tools: Array<{label: string; isDisabled?: boolean; onClick: () => void}>}) {
  const [s] = useLaptopSettings();
  const link = useLink();
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  if (!s) return null;
  const mine = view?.url && !view.error && !view.sharedFrom ? view.url : null;
  const check = async () => {
    setIsChecking(true);
    say('Going through your app on a phone and a big screen. This takes a minute.');
    const r = await window.crewsync.lookCheck.run(mine!);
    setIsChecking(false);
    if (!r.ok) return say(r.error);
    const fed = await window.crewsync.feedAi('mine', r.prompt);
    const found = r.pages.reduce((n, p) => n + p.problems.length, 0);
    const pages = r.pages.length === 1 ? '1 page' : `${r.pages.length} pages`;
    if (!fed.ok) return say(`Looked at ${pages}, but your AI could not be reached. Start it and check again.`);
    say(`Looked at ${pages}${found ? ` and noticed ${found === 1 ? '1 thing' : `${found} things`}` : ''}. Your AI is judging the pictures now.`);
    onAi('Your AI is looking at your app');
  };
  const items = [
    ...(s.devices ? [{label: view?.devices ? 'Back to one screen' : 'Phone and tablet side by side', isDisabled: !view?.url || !!view.error, onClick: () => window.crewsync.browser.devices(!view?.devices)}] : []),
    ...(s.lookCheck ? [{label: isChecking ? 'Stop the look check' : 'Look check with my AI', isDisabled: !mine, onClick: () => (isChecking ? window.crewsync.lookCheck.stop() : void check())}] : []),
    ...(s.previewLink ? [{label: 'Public link…', isDisabled: !mine && link?.state === 'off', onClick: () => setIsLinkOpen(true)}] : []),
    ...tools,
  ];
  if (!items.length) return null;
  return (
    <>
      <DropdownMenu button={{label: 'More', size: 'sm', variant: 'ghost'}} items={items} />
      <Dialog isOpen={isLinkOpen} onOpenChange={o => !o && setIsLinkOpen(false)} width={560} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>A public link to your app</Heading>
          {link?.state === 'on' ? (
            <>
              <Text>Anyone with this address can use your app until you stop it:</Text>
              <Text weight="semibold" style={{overflowWrap: 'anywhere', userSelect: 'all'}}>{link.url}</Text>
              <Text type="supporting" color="secondary">{`It stops by itself at ${new Date(link.until!).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'})}, or when CrewSync closes. Opened ${link.visits === 1 ? 'once' : `${link.visits} times`}.`}</Text>
              <HStack gap={2} wrap="wrap">
                <Button label="Copy the link" size="sm" variant="primary" onClick={() => void navigator.clipboard.writeText(link.url!)} />
                <Button label="Stop the link" size="sm" onClick={() => void window.crewsync.publicLink.stop()} />
                <Button label="Close" size="sm" variant="ghost" onClick={() => setIsLinkOpen(false)} />
              </HStack>
            </>
          ) : (
            <>
              <Text>For someone who does not have CrewSync. They open your app in any browser, on any device.</Text>
              <Text color="secondary">Anyone who has the address can use the app as you can on this laptop, and everything they load passes through localhost.run, a free service outside CrewSync. Environment files, hidden files and keys are held back. Live reloading does not work through the link.</Text>
              {link?.error && <Text color="secondary">{link.error}</Text>}
              <HStack gap={2}>
                <Button label={link?.state === 'starting' ? 'Making the link…' : 'Make the link'} size="sm" variant="primary" isDisabled={!mine || link?.state === 'starting'} onClick={() => void window.crewsync.publicLink.start(mine!)} />
                <Button label="Cancel" size="sm" variant="ghost" onClick={() => (link?.state === 'starting' && void window.crewsync.publicLink.stop(), setIsLinkOpen(false))} />
              </HStack>
            </>
          )}
        </VStack>
      </Dialog>
    </>
  );
}

/** Always in sight while the link is on, whichever page is open. */
export function PublicLinkSign() {
  const link = useLink();
  const [s] = useLaptopSettings();
  const isOn = link?.state === 'on';
  // Switched off in the settings: a link that is still up ends too.
  useEffect(() => {
    if (isOn && s && !s.previewLink) void window.crewsync.publicLink.stop();
  }, [isOn, s?.previewLink]);
  if (!isOn) return null;
  return (
    <HStack gap={2} vAlign="center">
      <Text type="supporting" color="secondary">Public link on</Text>
      <Button label="Stop the link" size="sm" onClick={() => void window.crewsync.publicLink.stop()} />
    </HStack>
  );
}
