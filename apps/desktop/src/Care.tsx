// Looking after CrewSync itself: what is new, a problem report you read first, a copy of your settings, quiet hours.
import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Switch} from '@astryxdesign/core/Switch';
import {Heading, Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TimeInput} from '@astryxdesign/core/TimeInput';
import type {ComponentProps} from 'react';
import type {SettingsFound} from '../electron/settings-copy';
import {NEWS} from './whatsNew';
import {useLaptopSettings} from './Look';

type Time = NonNullable<ComponentProps<typeof TimeInput>['value']>;

function NewsDialog({isOpen, onClose}: {isOpen: boolean; onClose: () => void}) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={o => !o && onClose()} width={560} maxHeight="80dvh" padding={6}>
      <VStack gap={4} style={{minHeight: 0, maxHeight: 'calc(80dvh - var(--spacing-12))'}}>
        <HStack gap={3} vAlign="center" style={{justifyContent: 'space-between'}}>
          <Heading level={3}>{`What's new in CrewSync ${NEWS[0]?.version ?? ''}`}</Heading>
          <Button label="Close" size="sm" onClick={onClose} />
        </HStack>
        <VStack gap={4} style={{overflow: 'auto', minHeight: 0}}>
          {NEWS.map((n, i) => (
            <VStack key={n.version} gap={3}>
              {i > 0 && <Heading level={4}>{`CrewSync ${n.version}`}</Heading>}
              {n.items.map(([title, about]) => (
                <VStack key={title} gap={0.5}>
                  <Text weight="semibold">{title}</Text>
                  <Text color="secondary">{about}</Text>
                </VStack>
              ))}
            </VStack>
          ))}
        </VStack>
      </VStack>
    </Dialog>
  );
}

/** Shows the news once, the first time a new version opens. */
export function WhatsNew() {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => void window.crewsync.care.whatsNew().then(v => v && NEWS[0]?.version === v && setIsOpen(true)), []);
  return <NewsDialog isOpen={isOpen} onClose={() => setIsOpen(false)} />;
}

function ReportDialog({onClose}: {onClose: () => void}) {
  const [text, setText] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => void window.crewsync.care.report().then(setText), []);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setIsCopied(true);
  };
  return (
    <Dialog isOpen onOpenChange={o => !o && onClose()} width={640} maxHeight="90dvh" padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>Report a problem</Heading>
        <Text>This is the whole report. Read it and change what you like. Nothing is sent from here: you copy it and paste it yourself.</Text>
        <TextArea label="The report" value={text} onChange={v => (setText(v), setIsCopied(false))} rows={14} />
        <Text type="supporting" color="secondary">Your name, folders and anything that looks like a key are taken out. Reports on GitHub are public and need a free GitHub account.</Text>
        <HStack gap={2} wrap="wrap">
          <Button label={isCopied ? 'Copied' : 'Copy the report'} variant="primary" onClick={() => void copy()} />
          <Button label="Open the page to paste it" onClick={() => void window.crewsync.care.reportPage()} />
          <Button label="Close" variant="ghost" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** The choices the window keeps for itself; which of them go in the file is checked again where it is written. */
const prefs = () => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('crewsync')).map(k => [k, localStorage.getItem(k) ?? '']));

export function CareSettings() {
  const [s, change] = useLaptopSettings();
  const [open, setOpen] = useState<'news' | 'report' | null>(null);
  const [found, setFound] = useState<Extract<SettingsFound, {ok: true}> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">News, problems and your settings</Text>
      <Switch label="What's new" description="Shows what changed, once, after an update." value={s.whatsNew} onChange={v => change({whatsNew: v})} />
      <Switch label="Problem reports" description="Keeps the last errors in memory so you can put them in a report. Never sent by itself." value={s.reportProblem} onChange={v => change({reportProblem: v})} />
      <HStack gap={2} wrap="wrap">
        <Button label="See what's new" size="sm" onClick={() => setOpen('news')} />
        {s.reportProblem && <Button label="Report a problem" size="sm" onClick={() => setOpen('report')} />}
        <Button label="Save my settings" size="sm" onClick={() => void window.crewsync.care.saveSettings(prefs()).then(r => setNote(r.ok ? `Saved to ${r.file}` : (r.error ?? null)))} />
        <Button
          label="Bring back settings"
          size="sm"
          onClick={() =>
            void window.crewsync.care.openSettings().then(r => {
              setNote(null);
              if (r.ok) setFound(r);
              else if (r.error) setNote(r.error);
            })
          }
        />
      </HStack>
      {note && <Text type="supporting" color="secondary" style={{overflowWrap: 'anywhere'}}>{note}</Text>}
      <NewsDialog isOpen={open === 'news'} onClose={() => setOpen(null)} />
      {open === 'report' && <ReportDialog onClose={() => setOpen(null)} />}
      <Dialog isOpen={!!found} onOpenChange={o => !o && setFound(null)} width={440} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Use the settings from this file?</Heading>
          <Text>{found?.changes ? `${found.changes} ${found.changes === 1 ? 'setting changes' : 'settings change'} on this laptop. Your name, rooms and folders stay as they are.` : 'They are the same as the ones you have now.'}</Text>
          <HStack gap={2}>
            <Button
              label="Use them"
              variant="primary"
              onClick={() => {
                change(found!.settings);
                for (const [k, v] of Object.entries(found!.prefs)) localStorage.setItem(k, v);
                setFound(null);
                setNote('Your settings are back. A few of them show after you reopen CrewSync.');
              }}
            />
            <Button label="Cancel" variant="ghost" onClick={() => setFound(null)} />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}

export function QuietSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={3}>
      <Switch label="Quiet hours" description="No pop-up notices between these times, also not when your AI needs you. Everything still waits inside CrewSync." value={s.quiet} onChange={v => change({quiet: v})} />
      {s.quiet && (
        <HStack gap={3} wrap="wrap">
          <TimeInput label="From" size="sm" value={s.quietFrom as Time} onChange={v => v && change({quietFrom: v.slice(0, 5)})} />
          <TimeInput label="Until" size="sm" value={s.quietTo as Time} onChange={v => v && change({quietTo: v.slice(0, 5)})} />
        </HStack>
      )}
    </VStack>
  );
}

/** A quiet line that says why the laptop is not going to sleep. */
export function AwakeSign() {
  const [isAwake, setIsAwake] = useState(false);
  useEffect(() => {
    void window.crewsync.care.isAwake().then(setIsAwake);
    return window.crewsync.care.onAwake(setIsAwake);
  }, []);
  return isAwake ? (
    <Text type="supporting" color="secondary" data-awake>
      Staying awake while your AI works
    </Text>
  ) : null;
}
