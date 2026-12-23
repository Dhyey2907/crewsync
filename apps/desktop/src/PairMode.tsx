// Pair mode: the question, the number, the sign that is always there while someone can type, and the stop.
// Every rule is enforced in the main process (electron/pair.ts); this only shows it and passes on clicks.
import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {PairView} from '../electron/pair';
import type {TermStore} from './useRoom';
import {useLaptopSettings} from './Look';
import {xtermOptions} from './Terminal';
import {followLook} from './termLook';
import {followSize} from './theirSize';

export function usePair(): PairView {
  const [v, setV] = useState<PairView>({request: null, guest: null, mine: null, last: null});
  useEffect(() => {
    void window.crewsync.pair.view().then(setV);
    return window.crewsync.pair.onView(setV);
  }, []);
  return v;
}

/** Counts down once a second. */
function useLeft(endsAt: number | undefined): string {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const t = setInterval(() => tick(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  const s = Math.max(0, Math.round(((endsAt ?? 0) - Date.now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Ben wants to type in your terminal." What that means, whether it is really Ben, and for how long. */
export function PairRequest({view}: {view: PairView}) {
  const [number, setNumber] = useState('');
  const [minutes, setMinutes] = useState('5');
  const [wrong, setWrong] = useState(false);
  const r = view.request;
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setNumber('');
    setWrong(false);
    setMinutes('5');
    // It can pop up while typing: a key meant for something else must not answer it.
    setSettled(false);
    if (!r?.id) return;
    const t = setTimeout(() => setSettled(true), 1000);
    return () => clearTimeout(t);
  }, [r?.id]);
  if (!r) return null;
  const allow = async () => {
    const ok = await window.crewsync.pair.allow(number, Number(minutes));
    setWrong(!ok);
    if (!ok) setNumber('');
  };
  return (
    <Dialog isOpen onOpenChange={o => !o && settled && window.crewsync.pair.refuse()} width={540} padding={6} purpose="form">
      <VStack gap={4}>
        <Heading level={3}>{`${r.name} wants to type in your terminal`}</Heading>
        <Text>
          {`If you allow this, ${r.name} can do anything in your terminal that you can, as if they sat at your laptop: run commands, read, change and delete your files, use accounts you are signed in to, and give your AI work on your plan. CrewSync does not check what they type.`}
        </Text>
        <Text>
          {`${r.name} sees a six-digit number. Ask for it on a call or in person, not in the room chat, and type it here. That way you know it is really them.`}
        </Text>
        <TextInput
          label="Their number"
          value={number}
          onChange={setNumber}
          placeholder="123456"
          status={wrong ? {type: 'error', message: `That is not the number. ${r.triesLeft} ${r.triesLeft === 1 ? 'try' : 'tries'} left.`} : undefined}
        />
        <Selector
          label="For how long"
          value={minutes}
          onChange={v => v && setMinutes(v)}
          options={[
            {value: '5', label: '5 minutes'},
            {value: '15', label: '15 minutes'},
            {value: '30', label: '30 minutes'},
          ]}
        />
        <Text type="supporting" color="secondary">
          You can stop it at any moment. It also stops when the time is up, when either of you loses the connection, when you stop sharing your terminal, and when you lock your laptop.
        </Text>
        <HStack gap={2}>
          <Button label="Allow typing" variant="primary" isDisabled={!settled || !r.ready || number.replace(/\D/g, '').length !== 6} onClick={() => void allow()} />
          <Button label="Don't allow" isDisabled={!settled} onClick={() => window.crewsync.pair.refuse()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** On every tab while it is on, for both people, and what happened afterwards. */
export function PairBar({view, onShow}: {view: PairView; onShow: () => void}) {
  const mine = useLeft(view.mine?.endsAt);
  const theirs = useLeft(view.guest?.endsAt);
  if (!view.guest && !view.mine && !view.last) return null;
  return (
    <VStack gap={2} padding={2}>
      {view.guest && (
        <Banner
          status="warning"
          title={`${view.guest.name} can type in your terminal`}
          description={`Anything you could do there, they can do too. ${theirs} left.`}
          collapsible={false}
          endContent={<Button label="Stop now" size="sm" variant="primary" onClick={() => window.crewsync.pair.stop()} />}
        />
      )}
      {view.mine && (
        <Banner
          status="info"
          title={
            view.mine.state === 'on'
              ? `You can type in ${view.mine.name}'s terminal`
              : view.mine.state === 'number'
                ? `Tell ${view.mine.name} this number: ${view.mine.number!.slice(0, 3)} ${view.mine.number!.slice(3)}`
                : `Asking ${view.mine.name}…`
          }
          description={
            view.mine.state === 'on'
              ? `It runs on their laptop, not on yours. ${mine} left.`
              : view.mine.state === 'number'
                ? 'Say it on a call or in person, not in the room chat. They type it in and choose how long you can type.'
                : 'Waiting for their CrewSync.'
          }
          collapsible={false}
          endContent={
            <HStack gap={2}>
              {view.mine.state === 'on' && <Button label="Show it" size="sm" onClick={onShow} />}
              <Button label={view.mine.state === 'on' ? 'Stop typing there' : 'Cancel'} size="sm" variant="ghost" onClick={() => window.crewsync.pair.stop()} />
            </HStack>
          }
        />
      )}
      {view.last && !view.guest && !view.mine && (
        <Banner status="info" title={view.last} collapsible={false} endContent={<Button label="OK" size="sm" variant="ghost" onClick={() => window.crewsync.pair.dismiss()} />} />
      )}
    </VStack>
  );
}

/** Under a teammate's live terminal: ask to type in it. */
export function PairAsk({id, name, view}: {id: string; name: string; view: PairView}) {
  if (view.mine) return null;
  return <Button label="Ask to type" size="sm" variant="ghost" tooltip={`${name} decides, for a few minutes at most`} onClick={() => window.crewsync.pair.ask(id)} />;
}

/** A teammate's terminal with my keyboard in it. */
export function PairTerminal({from, store}: {from: string; store: TermStore}) {
  const host = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const term = new XTerm({...xtermOptions(), cols: 120, rows: 30});
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    fit.fit();
    const offLook = followLook(term);
    const offSize = followSize(term, fit, host.current);
    // What the terminal answers by itself while old output is drawn isn't something I typed.
    let mine = false;
    term.write(store.history(from), () => (mine = true));
    const typed = term.onData(d => mine && window.crewsync.pair.type(d));
    const off = store.subscribe((f, data) => {
      if (f === from && data !== null) term.write(data);
    });
    term.focus();
    return () => {
      typed.dispose();
      off();
      offLook();
      offSize();
      term.dispose();
    };
  }, [from, store]);
  return <StackItem size="fill" ref={host} style={{minHeight: 0, minWidth: 0, overflow: 'auto', paddingInline: 'var(--spacing-2)'}} />;
}

export function PairSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <Switch
      label="Teammates can ask to type in my terminal"
      description="Off: nobody can ask. On: they can ask, and each time you decide, for one person and a few minutes. Someone who types there can do anything you can on this laptop."
      value={s.pairRequests}
      onChange={v => change({pairRequests: v})}
    />
  );
}
