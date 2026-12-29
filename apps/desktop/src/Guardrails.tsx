// Side panel "Rules": the host's rules, protected folders and the project brain, each with its own switch.
import {useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {List, ListItem} from '@astryxdesign/core/List';
import {Divider} from '@astryxdesign/core/Divider';
import {RULES_LIMIT, safeEntry, type ClientMessage, type RoomState} from '@crewsync/shared';
import {looksSecret} from './secretCheck';
import {clock, type Guard} from './useGuard';

type Props = {state: RoomState | null; myId: string | undefined; canSend: boolean; send: (m: ClientMessage) => boolean; lastError: string | null; guard: Guard};

export default function RulesPanel(props: Props) {
  if (!props.state || !props.guard.settings) return <Text color="secondary">Join or create a room to see its rules.</Text>;
  return (
    <VStack gap={5}>
      <Rules {...props} state={props.state} />
      <Divider />
      <Protected {...props} state={props.state} />
      <Divider />
      <Brain {...props} state={props.state} />
    </VStack>
  );
}

function Rules({state, myId, canSend, send, lastError, guard}: Props & {state: RoomState}) {
  const isHost = state.host === myId;
  const host = state.members.find(m => m.id === state.host)?.name ?? 'the host';
  const [draft, setDraft] = useState<string | null>(null);
  const rules = state.rules;
  // Looking at them here counts as having seen them.
  useEffect(() => {
    if (rules && rules.at > guard.settings!.rulesSeen) guard.set({rulesSeen: rules.at});
  }, [rules?.at]);
  const secret = draft ? looksSecret(draft) : null;
  const tooLong = (draft?.length ?? 0) > RULES_LIMIT;
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">Room rules</Text>
        <Text type="supporting" color="secondary">
          {isHost ? 'Every AI in the room gets these with every message.' : `Written by ${host}. Every AI in the room gets them with every message.`}
        </Text>
      </VStack>
      {draft !== null ? (
        <VStack gap={2}>
          <TextArea
            label="Rules for every AI"
            isLabelHidden
            value={draft}
            onChange={setDraft}
            rows={8}
            placeholder={'One rule per line, for example:\nNever touch the database\nWrite comments in English'}
            status={
              secret
                ? {type: 'error', message: `This looks like ${secret}. Everyone in the room can read the rules, so leave it out.`}
                : tooLong
                  ? {type: 'error', message: `At most ${RULES_LIMIT} characters.`}
                  : undefined
            }
          />
          <HStack gap={2}>
            <Button
              label="Save rules"
              variant="primary"
              size="sm"
              isDisabled={!canSend || !!secret || tooLong}
              onClick={() => {
                if (send({type: 'set_rules', text: draft.trim()})) setDraft(null);
              }}
            />
            <Button label="Cancel" variant="ghost" size="sm" onClick={() => setDraft(null)} />
          </HStack>
        </VStack>
      ) : (
        <VStack gap={2}>
          {rules ? (
            <List density="compact">
              {rules.text.split('\n').filter(l => l.trim()).map((l, i) => (
                <ListItem key={i} label={<Text>{l}</Text>} />
              ))}
            </List>
          ) : (
            <Text color="secondary">No rules yet.</Text>
          )}
          {rules && (
            <Text type="supporting" color="secondary">
              Last changed {clock(rules.at)}
            </Text>
          )}
          {isHost && (
            <HStack gap={2}>
              <Button label={rules ? 'Edit rules' : 'Write rules'} size="sm" isDisabled={!canSend} onClick={() => setDraft(rules?.text ?? '')} />
            </HStack>
          )}
        </VStack>
      )}
      {lastError && <Text color="secondary">{lastError}</Text>}
      <Switch
        label="My AI follows the room rules"
        description="Yours to decide. If you switch it off, the crew sees that you did."
        value={guard.settings!.followRules}
        onChange={v => {
          guard.set({followRules: v});
          send({type: 'activity', text: v ? 'switched the room rules back on for their AI' : 'switched off the room rules for their AI'});
        }}
      />
    </VStack>
  );
}

function Protected({state, myId, canSend, send, guard}: Props & {state: RoomState}) {
  const isHost = state.host === myId;
  const [path, setPath] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => void window.crewsync.projectFiles().then(setKnown), []);
  const clean = safeEntry(path.trim());
  const list = state.protected ?? [];
  const has = !!clean && list.some(p => p.path.toLowerCase() === clean.toLowerCase());
  const exists = !!clean && known.some(f => f.toLowerCase() === clean.toLowerCase() || f.toLowerCase().startsWith(`${clean.toLowerCase()}/`));
  const add = () => {
    if (clean && !has && send({type: 'protect', path: clean, on: true})) setPath('');
  };
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">Protected folders</Text>
        <Text type="supporting" color="secondary">
          AIs change these only after the host says OK. People can always edit them.
        </Text>
      </VStack>
      {list.length ? (
        <List density="compact">
          {list.map(p => (
            <ListItem
              key={p.path}
              label={<Text type="code">{p.path}</Text>}
              endContent={isHost ? <Button label={`Stop protecting ${p.path}`} size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'protect', path: p.path, on: false})}>Remove</Button> : undefined}
            />
          ))}
        </List>
      ) : (
        <Text color="secondary">Nothing is protected.</Text>
      )}
      {isHost && (
        <VStack gap={2}>
          <TextInput
            label="Folder or file"
            value={path}
            onChange={setPath}
            onEnter={add}
            placeholder="src/database"
            status={
              path.trim() && !clean
                ? {type: 'error', message: 'Use a path inside the project, like src/database.'}
                : clean && !exists && known.length
                  ? {type: 'warning', message: 'Not in your copy of the project yet. You can still protect it.'}
                  : undefined
            }
          />
          <HStack gap={2}>
            <Button label="Protect it" size="sm" isDisabled={!canSend || !clean || has} onClick={add} />
          </HStack>
        </VStack>
      )}
      <Text type="supporting" color="secondary">
        This stops mistakes; it is not a wall. File edits and commands that plainly name a protected path are stopped. A script or program that changes files by itself is not seen. When the room can't be reached, protected stays protected.
      </Text>
      <Switch
        label="Stop my AI at protected folders"
        description="If you switch it off, the crew sees that you did."
        value={guard.settings!.guardProtected}
        onChange={v => {
          guard.set({guardProtected: v});
          send({type: 'activity', text: v ? 'switched protected folders back on for their AI' : 'switched off protected folders for their AI'});
        }}
      />
    </VStack>
  );
}

function Brain({state, myId, canSend, send, guard}: Props & {state: RoomState}) {
  const [blocked, setBlocked] = useState(false);
  const [open, setOpen] = useState(false);
  const s = guard.settings!;
  useEffect(() => void window.crewsync.guard.brain().then(b => setBlocked(b.blocked)), [s.brainFile, state.notes.length]);
  const name = (id: string) => state.members.find(m => m.id === id)?.name ?? 'someone';
  const notes = [...state.notes].reverse();
  const kind = {decision: 'Decision', discovery: 'Good to know', 'dont-redo': "Don't redo"};
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text weight="semibold">Project brain</Text>
        <Text type="supporting" color="secondary">
          The crew's notes as one text that every AI reads when it starts, so nobody explains the project twice. Add notes under Notes.
        </Text>
      </VStack>
      {notes.length ? (
        <HStack gap={2}>
          <Button label={open ? 'Hide the notes' : `Show the ${notes.length === 1 ? 'note' : `${notes.length} notes`}`} size="sm" onClick={() => setOpen(!open)} />
        </HStack>
      ) : (
        <Text color="secondary">Empty until someone adds a note.</Text>
      )}
      {open && (
        <List density="compact">
          {notes.map(n => (
            <ListItem
              key={n.id}
              label={<Text>{n.text}</Text>}
              description={`${kind[n.kind]} · ${name(n.by)}`}
              endContent={n.by === myId || state.host === myId ? <Button label="Remove" size="sm" variant="ghost" isDisabled={!canSend} onClick={() => send({type: 'remove_note', id: n.id})} /> : undefined}
            />
          ))}
        </List>
      )}
      <Switch label="Give my AI the project brain" description="When it starts. Changes no file of yours." value={s.brain} onChange={v => guard.set({brain: v})} />
      <Switch
        label="Also keep it as a file in the project"
        description="Writes .claude/rules/crewsync-brain.md, so a Claude Code you start outside CrewSync reads it too. Your CLAUDE.md is never touched. Git will show it as a new file. It goes away when you switch this off or leave the room."
        value={s.brainFile}
        isDisabled={!s.brain}
        onChange={v => guard.set({brainFile: v})}
      />
      {blocked && s.brainFile && <Text color="secondary">There is already a file with that name that CrewSync didn't write, so it was left alone.</Text>}
    </VStack>
  );
}
