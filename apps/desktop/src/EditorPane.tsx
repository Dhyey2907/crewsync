// The code editor: open project files, type, save, and see teammates' cursors and what their AIs change.
// Saving writes to disk; file sharing takes it from there, by its own rules.
import {canTidy, tidy} from './tidy';
import {KEY} from './keys';
import {HistoryDialog} from './History';
import {WhyDialog} from './Why';
import type {Why} from '../electron/explore';
import {useCallback, useEffect, useRef, useState} from 'react';
import {basicSetup} from 'codemirror';
import {indentWithTab} from '@codemirror/commands';
import {Compartment, EditorState, Transaction} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import {VStack, HStack, StackItem} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Switch} from '@astryxdesign/core/Switch';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import type {ClientMessage, CursorMessage, RoomState} from '@crewsync/shared';
import {cameIn, crewMarks, languageFor, look, setMates, type Mate} from './codemirror';
import {lineChanges, merge} from './merge';
import {useLaptopSettings} from './Look';
import {editedFile} from './editedFile';

type Place = Extract<CursorMessage, {path: string}>;
export type OpenFiles = {files: string[]; active: string | null; open: (path: string) => void; close: (path: string) => void; show: (path: string) => void};

export function useOpenFiles(): OpenFiles {
  const [files, setFiles] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const open = useCallback((path: string) => {
    setFiles(f => (f.includes(path) ? f : [...f, path]));
    setActive(path);
  }, []);
  const close = useCallback((path: string) => {
    setFiles(f => {
      const left = f.filter(x => x !== path);
      setActive(a => (a === path ? (left.at(-1) ?? null) : a));
      return left;
    });
  }, []);
  return {files, active, open, close, show: setActive};
}

/** "Show me line 12 of this file": done once the file is open. */
const wanted = new Map<string, number>();
export function goToLine(path: string, line: number) {
  wanted.set(path, line);
  window.dispatchEvent(new Event('crewsync-line'));
}
function showWanted(v: EditorView | null, path: string) {
  const line = wanted.get(path);
  if (!v || !line) return;
  wanted.delete(path);
  const at = v.state.doc.line(Math.min(line, v.state.doc.lines));
  v.dispatch({selection: {anchor: at.from, head: at.to}, effects: EditorView.scrollIntoView(at.from, {y: 'center'})});
}

/** Where teammates are, as their CrewSync tells it. Someone who goes offline is nowhere. */
/** Where everyone is, kept between pages: a page that opens later shows it at once. */
let lastPlaces: Record<string, Place> = {};
export function useCursors(state: RoomState | null) {
  const [at, setAt] = useState<Record<string, Place>>(lastPlaces);
  useEffect(
    () =>
      window.crewsync.editor.onCursor((from, m) =>
        setAt(all => {
          const {[from]: _, ...rest} = all;
          return (lastPlaces = m.path === null ? rest : {...rest, [from]: m});
        }),
      ),
    [],
  );
  return Object.entries(at).filter(([id]) => state?.members.some(m => m.id === id && m.online && !m.hasLeft));
}

/** Whoever claimed this file or a folder it is in, if that isn't me. */
export function claimedByOther(state: RoomState | null, path: string, myId: string | undefined) {
  const p = path.toLowerCase();
  const c = state?.claims.find(c => {
    const mine = c.path.toLowerCase();
    return c.owner !== myId && c.expiresAt > Date.now() && (p === mine || p.startsWith(`${mine}/`));
  });
  return c ? {name: state!.members.find(m => m.id === c.owner)?.name ?? 'Someone', reason: c.reason, path: c.path} : null;
}

type Problem = {kind: 'both'; text: string; hash: string} | {kind: 'gone'} | {kind: 'other'};

function FileEditor(props: {
  path: string;
  isHidden: boolean;
  state: RoomState | null;
  myId: string | undefined;
  mates: Mate[];
  canClaim: boolean;
  send: (m: ClientMessage) => boolean;
  onDirty: (path: string, dirty: boolean) => void;
  autosave: boolean;
  onClose: () => void;
}) {
  const {path} = props;
  const host = useRef<HTMLElement | null>(null);
  const view = useRef<EditorView | null>(null);
  const lock = useRef(new Compartment()).current;
  const base = useRef({text: '', hash: ''});
  const problemRef = useRef<Problem | null>(null);
  const [problem, setProblemState] = useState<Problem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [askClose, setAskClose] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const claim = claimedByOther(props.state, path, props.myId);
  const latest = useRef(props);
  latest.current = props;
  const claimRef = useRef(claim);
  claimRef.current = claim;

  const setProblem = (p: Problem | null) => {
    problemRef.current = p;
    setProblemState(p);
  };
  const text = () => view.current?.state.doc.toString() ?? '';
  const touched = useCallback(() => {
    const d = text() !== base.current.text;
    setDirty(d);
    latest.current.onDirty(path, d);
  }, [path]);
  const keepDraft = useCallback(() => {
    if (!view.current) return;
    const now = text();
    window.crewsync.editor.keepDraft(path, now === base.current.text ? null : {text: now, baseHash: base.current.hash, baseText: base.current.text});
  }, [path]);

  /** Who most likely made a change that came in: the teammate whose edit of this file is the newest in the room. */
  const author = () => {
    const {state, myId} = latest.current;
    const l = [...(state?.log ?? [])].reverse().find(l => Date.now() - l.at < 90_000 && editedFile(l.text) === path);
    return l && l.by !== myId ? state?.members.find(m => m.id === l.by)?.name : undefined;
  };

  /** Put another version in the editor, marking the lines that changed. */
  const bring = useCallback((next: string, undoable: boolean) => {
    const v = view.current;
    if (!v) return;
    const changes = lineChanges(v.state.doc.toString(), next);
    if (!changes.length) return;
    let shift = 0;
    const marks = changes.map(c => {
      const from = c.from + shift;
      shift += c.insert.length - (c.to - c.from);
      return {from, to: from + c.insert.length};
    });
    v.dispatch({changes, effects: cameIn.of(marks), annotations: Transaction.addToHistory.of(undoable)});
    setTimeout(() => view.current?.dispatch({effects: cameIn.of(null)}), 6000);
  }, []);

  /** A new version is on disk. True when it could be combined with what is typed here. */
  const newOnDisk = useCallback(
    (theirs: {text: string; hash: string}) => {
      const mine = text();
      const both = merge(base.current.text, mine, theirs.text);
      if (both === null) {
        setProblem({kind: 'both', ...theirs});
        return false;
      }
      const wasTyping = mine !== base.current.text;
      base.current = theirs;
      setProblem(null);
      if (both !== mine) {
        bring(both, false);
        const who = author();
        setNote(`${who ? `${who}'s changes came in` : 'This file changed on disk'}${wasTyping ? ' and were combined with yours' : ''}.`);
      }
      touched();
      keepDraft();
      return true;
    },
    [bring, keepDraft, touched],
  );

  /** Lines up the code as it is typed here. Another edit in the meantime wins. */
  const tidyUp = async (isQuiet = false) => {
    const before = text();
    const r = await tidy(path, before, await window.crewsync.tidyOptions(path));
    if (!view.current || text() !== before) return;
    if (!r.ok) return setNote(r.error);
    if (r.text !== before) bring(r.text, true);
    if (!isQuiet) setNote(r.text === before ? 'It was tidy already.' : `Tidied up. ${KEY}+Z takes it back.`);
  };
  /** Ctrl+S and the Save button. Saving by itself while you type never moves your code around. */
  const saveNow = useRef(async () => {});
  saveNow.current = async () => {
    if (laptop?.tidyCode && laptop.tidyOnSave && canTidy(path) && !claimRef.current && !problemRef.current) await tidyUp(true);
    await save();
  };

  const saving = useRef(false);
  const save = useCallback(
    async (over?: string): Promise<boolean> => {
      if (saving.current || !view.current) return false;
      if (claimRef.current) {
        setNote(`${claimRef.current.name} claimed this file, so it isn't saved. What you typed is kept here.`);
        return false;
      }
      if (over === undefined && problemRef.current) return false; // the banner asks first
      saving.current = true;
      try {
        for (let i = 0; i < 3; i++) {
          const now = text();
          const r = await window.crewsync.editor.save(path, now, base.current.hash, over);
          if (r.ok) {
            base.current = {text: now, hash: r.hash};
            setProblem(null);
            setNote(r.copy ? `Saved. The version you replaced is kept in ${r.copy}` : null);
            touched();
            keepDraft();
            return true;
          }
          if (r.changed && over === undefined && newOnDisk(r.changed)) continue; // combined: save that
          if (r.changed) setProblem({kind: 'both', ...r.changed});
          else setNote(r.error);
          return false;
        }
        return false;
      } finally {
        saving.current = false;
      }
    },
    [path, keepDraft, newOnDisk, touched],
  );

  // Saves by itself a moment after the last key, unless something needs an answer first.
  const quiet = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saveSoon = useCallback(
    (ms = 1200) => {
      clearTimeout(quiet.current);
      quiet.current = setTimeout(() => {
        if (!latest.current.autosave || problemRef.current || claimRef.current || text() === base.current.text) return;
        if (saving.current) return saveSoon(300);
        void save();
      }, ms);
    },
    [save],
  );
  useEffect(() => () => clearTimeout(quiet.current), []);
  useEffect(() => saveSoon(), [props.autosave, claim?.path, problem, saveSoon]);

  // Open the file once, and look every second whether it changed on disk.
  useEffect(() => {
    let alive = true;
    let v: EditorView | null = null;
    let draftTimer: ReturnType<typeof setTimeout> | undefined;
    let cursorTimer: ReturnType<typeof setTimeout> | undefined;
    const tellCursor = () => {
      if (cursorTimer) return;
      cursorTimer = setTimeout(() => {
        cursorTimer = undefined;
        if (!view.current || latest.current.isHidden) return;
        const {head, anchor} = view.current.state.selection.main;
        const [h, a] = [head, anchor].map(p => {
          const l = view.current!.state.doc.lineAt(p);
          return {line: l.number, col: p - l.from};
        });
        window.crewsync.editor.cursor({kind: 'cursor', path, line: h.line, col: h.col, toLine: a.line, toCol: a.col});
      }, 150);
    };
    void window.crewsync.editor.open(path).then(r => {
      if (!alive || !host.current) return;
      if (!r.ok) return setError(r.error);
      setCanShare(r.canShareCursor);
      base.current = r.draft ? {text: r.draft.baseText, hash: r.draft.baseHash} : {text: r.text, hash: r.hash};
      if (r.draft) setNote("What you typed last time wasn't saved. It is back here.");
      v = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: r.draft?.text ?? r.text,
          extensions: [
            keymap.of([{key: 'Mod-s', preventDefault: true, run: () => (void saveNow.current(), true)}, indentWithTab]),
            basicSetup,
            languageFor(path),
            look,
            crewMarks,
            lock.of([]),
            EditorView.contentAttributes.of({'aria-label': `Editing ${path}`}),
            EditorView.updateListener.of(u => {
              if (u.docChanged) {
                touched();
                clearTimeout(draftTimer);
                draftTimer = setTimeout(keepDraft, 400);
                saveSoon();
              }
              if (u.docChanged || u.selectionSet || u.focusChanged) tellCursor();
            }),
          ],
        }),
      });
      view.current = v;
      showWanted(v, path);
      touched();
      tellCursor();
    });
    let looking = false;
    const t = setInterval(() => {
      if (!view.current || looking || saving.current) return;
      looking = true;
      const p = problemRef.current;
      const known = p?.kind === 'both' ? p.hash : base.current.hash;
      void window.crewsync.editor
        .changed(path, known)
        .then(c => {
          if (!alive || saving.current) return;
          if (c === 'gone') setProblem({kind: 'gone'});
          else if (c === 'other') setProblem({kind: 'other'});
          else if (c) newOnDisk(c);
          else if (problemRef.current && problemRef.current.kind !== 'both') setProblem(null);
        })
        .finally(() => (looking = false));
    }, 1000);
    window.addEventListener('beforeunload', keepDraft);
    return () => {
      alive = false;
      clearInterval(t);
      clearTimeout(draftTimer);
      clearTimeout(cursorTimer);
      window.removeEventListener('beforeunload', keepDraft);
      keepDraft();
      v?.destroy();
      view.current = null;
    };
  }, [path, keepDraft, lock, newOnDisk, save, saveSoon, touched]);

  useEffect(() => {
    const show = () => showWanted(view.current, path);
    window.addEventListener('crewsync-line', show);
    return () => window.removeEventListener('crewsync-line', show);
  }, [path]);

  const isLocked = !!claim;
  useEffect(() => {
    view.current?.dispatch({effects: lock.reconfigure(isLocked ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [])});
  }, [isLocked, lock, canShare]);
  const mates = JSON.stringify(props.mates);
  useEffect(() => {
    view.current?.dispatch({effects: setMates.of(JSON.parse(mates) as Mate[])});
  }, [mates, canShare]);
  useEffect(() => {
    if (!props.isHidden) view.current?.requestMeasure();
  }, [props.isHidden]);

  const close = async () => {
    if (dirty && props.autosave && !problem && !claim && (await save())) return props.onClose();
    if (text() !== base.current.text) setAskClose(true);
    else props.onClose();
  };
  const [isHistory, setIsHistory] = useState(false);
  const [laptop] = useLaptopSettings();
  const [reason, setReason] = useState<(Why & {line: number; text: string}) | null>(null);
  const askWhy = async () => {
    const v = view.current;
    if (!v) return;
    const line = v.state.doc.lineAt(v.state.selection.main.head);
    setReason({...(await window.crewsync.explore.why(path, line.number, line.text)), line: line.number, text: line.text});
  };
  return (
    <VStack gap={0} style={{height: '100%', minHeight: 0, display: props.isHidden ? 'none' : 'flex'}}>
      <HStack gap={2} vAlign="center" wrap="wrap" paddingInline={4} paddingBlock={2}>
        <Text type="code">{path}</Text>
        <Text type="supporting" color="secondary">
          {[error ? null : dirty ? (props.autosave && !problem && !claim ? 'Saving…' : 'Not saved yet') : 'Saved', ...props.mates.map(m => `${m.name} is here`)].filter(Boolean).join(' · ')}
        </Text>
        <StackItem size="fill" />
        {props.canClaim && !claim && (
          <Button
            label="Claim for 30 min"
            size="sm"
            variant="ghost"
            tooltip="Tells your crew and their AIs to stay out of this file"
            onClick={() => props.send({type: 'claim', paths: [path], reason: 'editing it in CrewSync', minutes: 30})}
          />
        )}
        {laptop?.why && <Button label="Why is this here?" size="sm" variant="ghost" tooltip="For the line your cursor is on" onClick={() => void askWhy()} />}
        {laptop?.tidyCode && canTidy(path) && !claim && <Button label="Tidy up" size="sm" variant="ghost" tooltip={`Lines up the code. It does the same as before. ${KEY}+Z takes it back.`} onClick={() => void tidyUp()} />}
        <Button label="History" size="sm" variant="ghost" onClick={() => setIsHistory(true)} />
        <Button
          label="Save a copy…"
          size="sm"
          variant="ghost"
          tooltip="The file as it was last saved"
          onClick={() => void window.crewsync.saved.copy(path).then(r => (r.ok ? setNote(`Copy saved in ${r.file}`) : r.error && setNote(r.error)))}
        />
        <Button label="Save" size="sm" variant="primary" isDisabled={!dirty || !!claim || problem?.kind === 'both'} onClick={() => void saveNow.current()} />
        <Button label="Close file" size="sm" variant="ghost" onClick={() => void close()} />
      </HStack>
      {error && (
        <VStack padding={4}>
          <Banner status="info" title="This file can't be opened here" description={error} collapsible={false} />
        </VStack>
      )}
      {claim && (
        <VStack paddingInline={4} paddingBlockEnd={2}>
          <Banner status="info" title={`${claim.name} claimed ${claim.path}`} description={`${claim.reason}. You can read it, and edit again when they release it.`} collapsible={false} />
        </VStack>
      )}
      {problem?.kind === 'both' && (
        <VStack paddingInline={4} paddingBlockEnd={2}>
          <Banner
            status="warning"
            title="This file changed on the same lines you are editing"
            description="Nothing is saved until you choose. If you use the new version, Ctrl+Z brings yours back. If you keep yours, a copy of the new one is kept."
            collapsible={false}
            endContent={
              <HStack gap={2}>
                <Button
                  label="Use the new version"
                  size="sm"
                  onClick={() => {
                    base.current = {text: problem.text, hash: problem.hash};
                    setProblem(null);
                    bring(problem.text, true);
                    touched();
                  }}
                />
                <Button label="Keep mine" size="sm" isDisabled={!!claim} onClick={() => void save(problem.hash)} />
              </HStack>
            }
          />
        </VStack>
      )}
      {problem && problem.kind !== 'both' && (
        <VStack paddingInline={4} paddingBlockEnd={2}>
          <Banner
            status="warning"
            title={problem.kind === 'gone' ? 'This file was deleted or moved' : 'This file is no longer plain text'}
            description="What you see here is still yours."
            collapsible={false}
            endContent={problem.kind === 'gone' ? <Button label="Save it again" size="sm" isDisabled={!!claim} onClick={() => void save('gone')} /> : undefined}
          />
        </VStack>
      )}
      {note && (
        <HStack gap={2} vAlign="center" paddingInline={4} paddingBlockEnd={2}>
          <StackItem size="fill" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
            <Text type="supporting">{note}</Text>
          </StackItem>
          <Button label="OK" size="sm" variant="ghost" style={{flexShrink: 0}} onClick={() => setNote(null)} />
        </HStack>
      )}
      <StackItem size="fill" ref={host} style={{minHeight: 0, minWidth: 0, overflow: 'hidden', display: error ? 'none' : undefined}} />
      <WhyDialog reason={reason} path={path} state={props.state} myId={props.myId} send={props.send} onClose={() => setReason(null)} />
      <HistoryDialog isOpen={isHistory} path={path} onClose={() => setIsHistory(false)} />
      <Dialog isOpen={askClose} onOpenChange={setAskClose} width={440} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Save before closing?</Heading>
          <Text>{`You changed ${path} and didn't save it.`}</Text>
          <HStack gap={2} wrap="wrap">
            <Button
              label="Save"
              variant="primary"
              isDisabled={!!claim}
              onClick={() => {
                setAskClose(false);
                void save().then(ok => ok && props.onClose());
              }}
            />
            <Button
              label="Keep for later"
              onClick={() => {
                keepDraft();
                props.onClose();
              }}
            />
            <Button
              label="Throw away"
              variant="ghost"
              onClick={() => {
                bring(base.current.text, false);
                keepDraft();
                props.onClose();
              }}
            />
          </HStack>
        </VStack>
      </Dialog>
    </VStack>
  );
}

export default function EditorPane(props: {
  open: OpenFiles;
  isHidden: boolean;
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  /** Cursors go with file sharing: without it nobody else has these files to see them in. */
  filesShared: boolean;
  send: (m: ClientMessage) => boolean;
  colorOf: (id: string) => string;
}) {
  const {files, active} = props.open;
  const [s, change] = useLaptopSettings();
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const onDirty = useCallback((path: string, d: boolean) => setDirty(all => (!!all[path] === d ? all : {...all, [path]: d})), []);
  const cursors = useCursors(props.state);
  const showing = !props.isHidden && !!active;
  useEffect(() => {
    if (!showing) window.crewsync.editor.cursor({kind: 'cursor', path: null});
  }, [showing]);
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? 'Someone';
  const short = (p: string) => (files.filter(f => f.split('/').pop() === p.split('/').pop()).length > 1 ? p : p.split('/').pop()!);
  return (
    <VStack gap={0} style={{height: '100%', minHeight: 0, display: props.isHidden ? 'none' : 'flex'}}>
      {files.length === 0 ? (
        <EmptyState title="No file open" description="Choose a file under Project files, on the left." />
      ) : (
        <>
          <HStack gap={3} vAlign="center" paddingInlineEnd={4}>
            <StackItem size="fill" style={{minWidth: 0, overflowX: 'auto', overflowY: 'hidden'}}>
              <TabList value={active ?? ''} onChange={props.open.show} size="sm" hasDivider={false}>
                {files.map(f => (
                  <Tab key={f} label={dirty[f] && !s?.autosave ? `${short(f)} (not saved)` : short(f)} value={f} />
                ))}
              </TabList>
            </StackItem>
            {s && props.canSend && props.filesShared && <Switch label="Show my crew where I am" value={s.shareCursor} onChange={v => change({shareCursor: v})} />}
          </HStack>
          {files.map(f => (
            <StackItem key={f} size={f === active ? 'fill' : undefined} style={{minHeight: 0, display: f === active ? undefined : 'none'}}>
              <FileEditor
                path={f}
                isHidden={f !== active || props.isHidden}
                state={props.state}
                myId={props.myId}
                mates={cursors.filter(([, c]) => c.path === f).map(([id, c]) => ({id, name: name(id), color: props.colorOf(id), line: c.line, col: c.col, toLine: c.toLine, toCol: c.toCol}))}
                canClaim={props.canSend}
                send={props.send}
                onDirty={onDirty}
                autosave={!!s?.autosave}
                onClose={() => props.open.close(f)}
              />
            </StackItem>
          ))}
        </>
      )}
    </VStack>
  );
}

export function EditorSettings() {
  const [s, change] = useLaptopSettings();
  if (!s) return null;
  return (
    <VStack gap={4}>
      <Switch label="Code editor" description="Open and change project files by clicking them under Project files." value={s.editor} onChange={v => change({editor: v})} />
      <Switch
        label="Show my crew where I am"
        description="In a file you have open: its name and your cursor, never what you type. Works while file sharing is on, and not for files CrewSync doesn't share, like .env."
        value={s.shareCursor}
        isDisabled={!s.editor}
        onChange={v => change({shareCursor: v})}
      />
      <Switch label="Tidy up" description="A button in the editor that lines up code the usual way, or the way the project's .prettierrc says." value={s.tidyCode} isDisabled={!s.editor} onChange={v => change({tidyCode: v})} />
      <Switch label="Tidy up when I save" description={`Only when you press Save or ${KEY}+S, not while CrewSync saves by itself.`} value={s.tidyOnSave} isDisabled={!s.editor || !s.tidyCode} onChange={v => change({tidyOnSave: v})} />
    </VStack>
  );
}
