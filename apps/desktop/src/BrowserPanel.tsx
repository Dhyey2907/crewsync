// Browser tab: the project's running app inside CrewSync. "Pick" lets you click parts of the page, write
// what to change, and send the marks to your own AI, a teammate or the board.
import {AppShareControls, AppShareNote} from './AppShare';
import ServerList, {PortClash, type Servers} from './Servers';
import {AppExtras} from './RunningApp';
import AppErrors from './AppErrors';
import {useAppTools} from './AppTools';
import {useBeforeAfter} from './BeforeAfter';
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {ToggleButton} from '@astryxdesign/core/ToggleButton';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {Divider} from '@astryxdesign/core/Divider';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Icon} from '@astryxdesign/core/Icon';
import {Switch} from '@astryxdesign/core/Switch';
import {ArrowLeftIcon, ArrowPathIcon, CursorArrowRaysIcon, ServerStackIcon} from '@heroicons/react/24/outline';
import {marksForOthers, marksPrompt, type ClientMessage, type RoomState} from '@crewsync/shared';
import type {BrowserState, NewMark} from '../electron/browser';

const KEY = 'crewsync.browser';
export const browserOn = () => localStorage.getItem(KEY) !== 'off';

type Marked = NewMark & {isOn: boolean};
/** Kept while you look at other tabs; gone when CrewSync closes. */
let keptMarks: Marked[] = [];

const styles: Record<string, CSSProperties> = {
  page: {minWidth: 0, minHeight: 0, position: 'relative', overflow: 'hidden'},
  still: {width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top left', display: 'block'},
  marks: {width: 300, flexShrink: 0, overflow: 'auto', minHeight: 0},
  shot: {maxWidth: '100%', maxHeight: 120, alignSelf: 'flex-start', borderRadius: 'var(--radius-inner)', border: '1px solid var(--color-border)'},
  row: {minHeight: 0},
};

export function useBrowser(): BrowserState | null {
  const [state, setState] = useState<BrowserState | null>(null);
  useEffect(() => {
    void window.crewsync.browser.state().then(setState);
    return window.crewsync.browser.onState(setState);
  }, []);
  return state;
}

/**
 * Keeps the real page view (it is drawn by Electron on top of this window) exactly over `el`. While a
 * dialog or menu lies over it, a still picture is shown instead, because the view would cover them.
 */
function usePlacement(el: React.RefObject<HTMLElement | null>): string | null {
  const [still, setStill] = useState<string | null>(null);
  useEffect(() => {
    let last = '';
    let isCovered = false;
    let isBusy = false;
    let isOver = false;
    const tick = async () => {
      if (!el.current || isBusy) return;
      const r = el.current.getBoundingClientRect();
      const rect = {x: r.x, y: r.y, width: r.width, height: r.height};
      if (JSON.stringify(rect) !== last) {
        last = JSON.stringify(rect);
        window.crewsync.browser.place(rect.width > 1 && rect.height > 1 ? rect : null);
      }
      const over = [...document.querySelectorAll('dialog[open], :popover-open, [data-over-browser]')].some(o => {
        const b = o.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
      });
      if (over === isCovered) return;
      isBusy = true;
      isCovered = over;
      const picture = await window.crewsync.browser.cover(over);
      isBusy = false;
      if (!isOver) setStill(over ? picture : null);
    };
    const timer = setInterval(() => void tick(), 100);
    void tick();
    return () => {
      isOver = true;
      clearInterval(timer);
      window.crewsync.browser.place(null);
      void window.crewsync.browser.cover(false);
    };
  }, [el]);
  return still;
}

export default function BrowserPanel(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  /** The address the preview found, if it runs. */
  previewUrl: string | null;
  servers: Servers;
  /** The AI was given something: show the terminal. */
  onAi: (text: string) => void;
}) {
  const view = useBrowser();
  const page = useRef<HTMLDivElement | null>(null);
  const still = usePlacement(page);
  const [address, setAddress] = useState('');
  const [isListOpen, setIsListOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [marks, setMarksState] = useState<Marked[]>(keptMarks);
  const [isSending, setIsSending] = useState(false);
  const tools = useAppTools({view, state: props.state, canSend: props.canSend, send: props.send, onAi: props.onAi, say: setNote});
  const looks = useBeforeAfter({view, ai: props.state?.members.find(m => m.id === props.myId)?.ai?.state, say: setNote});
  const setMarks = (f: (m: Marked[]) => Marked[]) => {
    keptMarks = f(keptMarks);
    setMarksState(keptMarks);
  };

  useEffect(() => setAddress(view?.sharedFrom ? '' : (view?.url ?? '')), [view?.url, view?.sharedFrom]);
  useEffect(() => window.crewsync.browser.onMark(m => setMarks(all => [...all, {...m, isOn: true}])), []);
  useEffect(() => window.crewsync.browser.onBlocked(url => setNote(`That link leaves the app (${url}), so it isn't opened here.`)), []);
  useEffect(() => {
    window.crewsync.browser.pins(marks.map((m, i) => ({n: i + 1, selector: m.selector, page: m.page})));
  }, [marks.map(m => m.id).join()]);

  const go = async (to: string) => {
    setNote(null);
    const r = await window.crewsync.browser.go(to);
    if (r.ok || !r.error) return;
    setNote(r.error);
    // The page didn't change, so the address bar goes back to what is really shown.
    const now = await window.crewsync.browser.state();
    if (now.url && !now.sharedFrom) setAddress(now.url);
  };
  // The preview found the app's address: show it, unless something is open already.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!props.previewUrl || !view || opened.current === props.previewUrl) return;
    opened.current = props.previewUrl;
    if (!view.url || view.error) void go(props.previewUrl);
  }, [props.previewUrl, view]);

  const chosen = marks.filter(m => m.isOn);
  const isReady = chosen.length > 0 && chosen.every(m => m.wish.trim()) && !isSending;
  const clearSent = (text: string) => {
    const sent = new Set(chosen.map(m => m.id));
    setMarks(all => all.filter(m => !sent.has(m.id)));
    window.crewsync.browser.pick(false);
    setNote(text);
  };
  const count = chosen.length === 1 ? '1 mark' : `${chosen.length} marks`;
  const toMyAi = async () => {
    setIsSending(true);
    const r = await window.crewsync.feedAi('mine', marksPrompt(chosen));
    setIsSending(false);
    if (!r.ok) return setNote(r.error ?? "Your AI couldn't be reached");
    clearSent(`${count} sent to your AI.`);
    props.onAi(`Your AI got ${count} from the page`);
  };
  const toTeammate = (id: string, name: string) => {
    const ok = marksForOthers(chosen).every(t => props.send({type: 'handoff', to: id, task: t.title, done: 'Marked in the running app, nothing changed yet.', next: t.text, files: []}));
    if (ok) clearSent(`${count} handed to ${name}.`);
  };
  const toBoard = () => {
    const ok = chosen.every(m => marksForOthers([m]).every(t => props.send({type: 'board_add', kind: 'task', title: t.title, detail: t.text})));
    if (ok) clearSent(`${count} put on the board.`);
  };
  const others = (props.state?.members ?? []).filter(m => m.id !== props.myId && !m.hasLeft);
  const isOpen = !!view?.url && !view.error;

  return (
    <VStack height="100%" gap={0}>
      <HStack gap={2} vAlign="center" padding={2} wrap="wrap">
        <Button label="Back" tooltip="Back" isIconOnly size="sm" variant="ghost" icon={<Icon icon={ArrowLeftIcon} size="sm" />} isDisabled={!view?.canGoBack} onClick={() => window.crewsync.browser.nav('back')} />
        <Button label="Reload" tooltip="Reload" isIconOnly size="sm" variant="ghost" icon={<Icon icon={ArrowPathIcon} size="sm" />} isDisabled={!view?.url} onClick={() => window.crewsync.browser.nav('reload')} />
        <StackItem size="fill">
          <TextInput label="Address" isLabelHidden size="sm" value={address} onChange={setAddress} onEnter={() => void go(address)} placeholder="Type a URL" />
        </StackItem>
        <ToggleButton
          label={view?.picking ? 'Picking' : 'Pick'}
          size="sm"
          icon={<Icon icon={CursorArrowRaysIcon} size="sm" />}
          isPressed={!!view?.picking}
          isDisabled={!isOpen || !!view?.devices}
          onPressedChange={on => window.crewsync.browser.pick(on)}
        >
          {view?.picking ? 'Picking' : 'Pick'}
        </ToggleButton>
        <Button
          label="Dev servers"
          tooltip="Dev servers"
          isIconOnly
          size="sm"
          variant="ghost"
          icon={<Icon icon={ServerStackIcon} size="sm" />}
          isDisabled={!isOpen}
          onClick={() => setIsListOpen(true)}
        />
        <PortClash servers={props.servers} />
        <Dialog isOpen={isListOpen} onOpenChange={setIsListOpen} width={480} padding={5}>
          <VStack gap={4}>
            <Heading level={3}>Dev servers</Heading>
            {isListOpen && <ServerList servers={props.servers} onDone={() => setIsListOpen(false)} />}
          </VStack>
        </Dialog>
        <AppShareControls view={view} state={props.state} canShare={props.canSend} say={setNote} />
        <AppErrors state={props.state} canSend={props.canSend} send={props.send} onAi={props.onAi} say={setNote} />
        <AppExtras view={view} say={setNote} onAi={props.onAi} tools={[...looks.items, ...tools.items]} />
        {looks.dialog}
        {tools.dialog}
      </HStack>
      <AppShareNote view={view} state={props.state} />
      {(note || view?.picking || tools.hint) && (
        <HStack paddingInline={3} paddingBlockEnd={2}>
          <Text type="supporting" color="secondary">
            {view?.picking ? 'Click the parts you want changed. Press Esc or Pick again to stop.' : [tools.hint, note].filter(Boolean).join(' ')}
          </Text>
        </HStack>
      )}
      <Divider />
      <StackItem size="fill" style={styles.row}>
        <HStack height="100%" gap={0}>
          <StackItem size="fill" ref={page} style={styles.page} data-browser-page="">
            {isOpen ? (
              still && <img src={still} alt="" style={styles.still} />
            ) : (
              <VStack height="100%" gap={4} padding={5} vAlign="center" hAlign="center" style={{overflow: 'auto'}}>
                {view?.error && (
                  <VStack gap={1} hAlign="center">
                    <Heading level={3}>{view.error}</Heading>
                    <Text color="secondary">{view.url ?? ''}</Text>
                  </VStack>
                )}
                <ServerList servers={props.servers} />
              </VStack>
            )}
          </StackItem>
          {tools.panel && (
            <>
              <Divider orientation="vertical" />
              <VStack gap={4} padding={3} style={styles.marks}>
                {tools.panel}
              </VStack>
            </>
          )}
          {!tools.panel && marks.length > 0 && (
            <>
              <Divider orientation="vertical" />
              <VStack gap={4} padding={3} style={styles.marks}>
                <Heading level={4} accessibilityLevel={2}>
                  What to change
                </Heading>
                {marks.map((m, i) => (
                  <VStack key={m.id} gap={2}>
                    <HStack gap={2} vAlign="center">
                      <StackItem size="fill">
                        <CheckboxInput
                          label={`${i + 1}. ${m.text || m.tag}`.slice(0, 60)}
                          description={`${m.tag} on ${m.page}`}
                          value={m.isOn}
                          onChange={v => setMarks(all => all.map(x => (x.id === m.id ? {...x, isOn: v} : x)))}
                        />
                      </StackItem>
                      <Button label="Remove" size="sm" variant="ghost" onClick={() => setMarks(all => all.filter(x => x.id !== m.id))} />
                    </HStack>
                    {m.picture && <img src={m.picture} alt={`The marked ${m.tag}`} style={styles.shot} />}
                    <TextArea
                      label={`What to change at ${i + 1}`}
                      isLabelHidden
                      rows={2}
                      value={m.wish}
                      onChange={v => setMarks(all => all.map(x => (x.id === m.id ? {...x, wish: v} : x)))}
                      placeholder="What should change here?"
                    />
                  </VStack>
                ))}
                <VStack gap={2}>
                  <Button label={isSending ? 'Sending…' : `Send ${count} to my AI`} variant="primary" isDisabled={!isReady} onClick={() => void toMyAi()} />
                  <HStack gap={2} wrap="wrap">
                    <DropdownMenu
                      button={{label: 'Hand to…', size: 'sm', isDisabled: !isReady || !props.canSend || !others.length}}
                      items={others.map(o => ({label: o.name, onClick: () => toTeammate(o.id, o.name)}))}
                    />
                    <Button label="Put on the board" size="sm" isDisabled={!isReady || !props.canSend} onClick={toBoard} />
                  </HStack>
                  {!isReady && !isSending && (
                    <Text type="supporting" color="secondary">
                      {chosen.length ? 'Write what should change for each ticked one.' : 'Tick the ones you want to send.'}
                    </Text>
                  )}
                </VStack>
              </VStack>
            </>
          )}
        </HStack>
      </StackItem>
    </VStack>
  );
}

/** The switches for this file's features, in App settings. */
export function BrowserSettings({onChanged}: {onChanged: () => void}) {
  const [isOn, setIsOn] = useState(browserOn);
  return (
    <VStack gap={4}>
      <Text type="label" color="secondary">
        Your running app
      </Text>
      <Switch
        label="Browser tab"
        description="Shows your running app inside CrewSync, so you can point at parts of it and tell your AI what to change."
        value={isOn}
        onChange={v => {
          localStorage.setItem(KEY, v ? 'on' : 'off');
          setIsOn(v);
          if (!v) {
            void window.crewsync.browser.close();
            void window.crewsync.appShare.stop();
          }
          onChanged();
        }}
      />
    </VStack>
  );
}
