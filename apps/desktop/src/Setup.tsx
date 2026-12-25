// What this laptop needs for CrewSync, and how to get what is missing. Nothing is installed or run for you.
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Code} from '@astryxdesign/core/Code';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import type {Finding} from '../electron/doctor';
import CopyButton from './CopyButton';
import {useLaptopSettings} from './Look';
import SettingsSection from './SettingsSection';

export function SetupSection(o: {terminal: string; say: (t: string) => void}) {
  const [settings] = useLaptopSettings();
  if (!settings?.setupCheck) return null;
  return (
    <SettingsSection id="setup" title="Setup check" about="Claude Code, Git, Node and what to do if one is missing">
      <SetupCheck {...o} />
    </SettingsSection>
  );
}

function SetupCheck({terminal, say}: {terminal: string; say: (t: string) => void}) {
  const [found, setFound] = useState<Finding[] | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const check = async () => {
    setIsBusy(true);
    setFound(await window.crewsync.doctor());
    setIsBusy(false);
  };
  const type = async (command: string) => {
    if (!(await window.crewsync.previewState(terminal)).isIdle) return say('Something is running in your terminal. Copy the command instead.');
    window.crewsync.pty.write(terminal, command);
    say('It is in your terminal. Read it, then press Enter to run it.');
  };
  const missing = (found ?? []).filter(f => f.state === 'missing' && !f.isOptional).length;
  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center">
        <Button label={found ? 'Check again' : 'Check this laptop'} isDisabled={isBusy} onClick={() => void check()} />
        <Text color="secondary">{isBusy ? 'Looking…' : !found ? 'Only looks. It changes nothing.' : missing ? `${missing} ${missing === 1 ? 'thing needs' : 'things need'} you.` : 'This laptop is ready.'}</Text>
      </HStack>
      {found?.map(f => (
        <HStack key={f.id} gap={3} vAlign="start">
          <StatusDot variant={f.state === 'ok' ? 'success' : f.state === 'unknown' || f.isOptional ? 'neutral' : 'warning'} label={f.state === 'ok' ? 'Ready' : 'Missing'} />
          <StackItem size="fill">
            <VStack gap={1}>
              <Text weight="semibold">{f.isOptional && f.state !== 'ok' ? `${f.label} (optional)` : f.label}</Text>
              <Text color="secondary">{f.text}</Text>
              {f.command && (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Code>{f.command}</Code>
                  <CopyButton text={f.command} />
                  <Button label="Put it in my terminal" size="sm" variant="ghost" onClick={() => void type(f.command!)} />
                </HStack>
              )}
              {f.url && (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text>{`Get it from ${f.url.replace('https://', '')}`}</Text>
                  <CopyButton text={f.url} />
                </HStack>
              )}
            </VStack>
          </StackItem>
        </HStack>
      ))}
      {missing > 0 && <Text type="supporting" color="secondary">After installing something, close CrewSync and open it again so it notices.</Text>}
    </VStack>
  );
}
