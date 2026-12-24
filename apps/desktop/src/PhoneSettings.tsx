// "Your phone" in Room settings: switch it on, connect with a one-time code, disconnect at once.
import {useCallback, useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Switch} from '@astryxdesign/core/Switch';
import {List, ListItem} from '@astryxdesign/core/List';
import {PHONE_CODE_MINUTES, PHONE_IDLE_DAYS} from '@crewsync/shared';
import type {PhoneCode, PhonesView} from '../electron/phones';
import {QrCode} from './QrCode';
import {useLaptopSettings} from './Look';

const isLocal = (link: string) => /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(link);

export function PhoneSettings({roomId}: {roomId: string}) {
  const [laptop, change] = useLaptopSettings();
  const [view, setView] = useState<PhonesView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<PhoneCode | null>(null);
  const [before, setBefore] = useState<string[]>([]);

  const run = useCallback(async (action: 'on' | 'off' | 'list' | 'disconnect', id?: string) => {
    const r = await window.crewsync.phones(action, id);
    if (r.ok) setView(r);
    // The quiet refresh every few seconds doesn't raise an alarm; what the person pressed does.
    if (action !== 'list') setError(r.ok ? null : (r.error ?? 'Something went wrong'));
    return r;
  }, []);

  const on = !!view?.on;
  useEffect(() => {
    void run('list');
  }, [run, roomId]);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => void run('list'), code ? 2000 : 8000);
    return () => clearInterval(t);
  }, [on, run, !!code]);

  // The code was used: a phone that wasn't there before has appeared.
  const phones = view?.phones ?? [];
  const arrived = code ? phones.find(p => !before.includes(p.id)) : undefined;

  const press = async (action: 'on' | 'off' | 'disconnect', id?: string) => {
    setBusy(true);
    await run(action, id);
    setBusy(false);
  };
  const connect = async () => {
    setBusy(true);
    setError(null);
    const list = await run('list');
    const r = await window.crewsync.phones('code');
    setBusy(false);
    if (!r.ok) return setError(r.error ?? 'Could not make a code');
    setBefore((list.phones ?? []).map(p => p.id));
    setCode(r);
  };

  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Your phone
      </Text>
      <Switch
        label="Use my phone with this room"
        description="A web page where you see who's online and what each AI is doing, chat, and answer handoffs, as you. It can't open terminals or files, manage the room, or start an AI. Turning this off disconnects your phones at once."
        value={on}
        isDisabled={busy}
        onChange={v => void press(v ? 'on' : 'off')}
      />
      {on && laptop && (
        <Switch
          label="Answer my AI's questions from my phone"
          description="When your AI needs your OK, your own phones show what it wants to do, with Allow once and No. You can still answer on this laptop. Anyone holding your unlocked phone could say yes, so this stays off until you want it."
          value={laptop.phoneApprove}
          onChange={v => change({phoneApprove: v})}
        />
      )}
      {error && <Text color="secondary">{error}</Text>}
      {on && phones.length > 0 && (
        <List density="compact">
          {phones.map(p => (
            <ListItem
              key={p.id}
              label={<Text>{p.name}</Text>}
              description={
                <Text type="supporting" color="secondary">
                  {p.online ? 'Open now' : `Last used ${new Date(p.lastSeen).toLocaleString()}`}
                </Text>
              }
              endContent={<Button label="Disconnect" size="sm" isDisabled={busy} onClick={() => void press('disconnect', p.id)} />}
            />
          ))}
        </List>
      )}
      {on && (
        <VStack gap={2}>
          <HStack>
            <Button label="Connect a phone" size="sm" isDisabled={busy} onClick={() => void connect()} />
          </HStack>
          <Text type="supporting" color="secondary">
            {`Lost your phone? Disconnect it here. A phone not used for ${PHONE_IDLE_DAYS} days is disconnected by itself.`}
          </Text>
        </VStack>
      )}
      <Dialog isOpen={!!code} onOpenChange={o => !o && setCode(null)} width={440} padding={6}>
        {code?.link && (
          <VStack gap={4}>
            <Heading level={3}>{arrived ? 'Your phone is connected' : 'Connect your phone'}</Heading>
            {arrived ? (
              <Text>{`${arrived.name} can now see this room. If that wasn't you, disconnect it in Room settings.`}</Text>
            ) : (
              <>
                <Text>Point your phone's camera at this, open the page, and press Connect. Only for your own phone: whoever uses this code acts as you.</Text>
                <QrCode text={code.link} label="QR code that opens the phone page" />
                <VStack gap={1}>
                  <Text type="supporting" color="secondary">
                    {`Or open ${code.link.split('#')[0]} on your phone and type`}
                  </Text>
                  <Heading level={2}>{code.code ?? ''}</Heading>
                  <Text type="supporting" color="secondary">
                    {`Works once, for ${PHONE_CODE_MINUTES} minutes.`}
                  </Text>
                </VStack>
                {isLocal(code.link) && <Text color="secondary">This room's relay runs on this laptop, so a phone can't reach it. It works with the online relay.</Text>}
              </>
            )}
            <HStack gap={2}>
              <Button label="Done" variant={arrived ? 'primary' : 'secondary'} onClick={() => setCode(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
