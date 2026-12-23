// The changelog writer: tick what goes in, see the exact change to the file, then write it. Nothing in the
// file is changed or removed, and nothing is written before "Write it".
import {useCallback, useEffect, useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog} from '@astryxdesign/core/Dialog';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DEFAULT_CHANGELOG_HEADING, shortTitle, type RoomState} from '@crewsync/shared';
import type {ChangelogDraft, ChangelogPreview} from '../electron/changelog';

export default function ChangelogPanel(props: {state: RoomState | null}) {
  const [draft, setDraft] = useState<ChangelogDraft | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [heading, setHeading] = useState(DEFAULT_CHANGELOG_HEADING);
  const [preview, setPreview] = useState<ChangelogPreview | null>(null);
  const [note, setNote] = useState<{ok: boolean; text: string} | null>(null);
  const done = (props.state?.board ?? []).filter(t => t.status === 'done');
  const key = done.map(t => t.id).join(' ');
  const load = useCallback(async () => {
    const d = await window.crewsync.git.changelog.draft(done.map(t => ({title: shortTitle(t.title), kind: t.kind})));
    setDraft(d);
    setTicked(d.items.map(i => i.text));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => void load(), [load]);

  if (!draft) return <Text color="secondary">Looking at finished tasks and commits…</Text>;
  const chosen = draft.items.filter(i => ticked.includes(i.text));
  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        {`Adds finished board tasks and the commits since the last time to ${draft.file}. What is already in the file stays as it is.`}
      </Text>
      {draft.error && <Banner status="warning" title={draft.error} collapsible={false} />}
      {!draft.error && draft.items.length === 0 && <Text color="secondary">Nothing new to add: no finished tasks or commits that the file doesn't mention yet.</Text>}
      {!draft.error && draft.items.length > 0 && (
        <>
          <CheckboxList label="Lines to add" isLabelHidden value={ticked} onChange={setTicked} density="compact">
            {draft.items.map(i => (
              <CheckboxListItem
                key={i.text}
                value={i.text}
                aria-label={i.text}
                label={<Text>{i.text}</Text>}
                description={<Text type="supporting" color="secondary">{`${i.kind} · from ${i.from === 'board' ? 'the board' : 'a commit'}`}</Text>}
              />
            ))}
          </CheckboxList>
          <TextInput label="Under the heading" value={heading} onChange={setHeading} />
          <HStack>
            <Button
              label="See the change"
              size="sm"
              variant="primary"
              isDisabled={!chosen.length}
              onClick={() =>
                void window.crewsync.git.changelog.preview(heading, chosen).then(p => {
                  setNote(p.ok ? null : {ok: false, text: p.error ?? "That didn't work."});
                  if (p.ok) setPreview(p);
                })
              }
            />
          </HStack>
        </>
      )}
      {note && <Banner status={note.ok ? 'success' : 'error'} title={note.text} collapsible={false} />}
      <Dialog isOpen={!!preview} onOpenChange={o => !o && setPreview(null)} width={900} padding={6}>
        {preview && (
          <VStack gap={4}>
            <Heading level={3}>{draft.exists ? `Add this to ${draft.file}?` : `Make ${draft.file} with this?`}</Heading>
            <Text color="secondary">Lines starting with + are added. Nothing is committed.</Text>
            <CodeBlock code={preview.patch ?? ''} isDiff title={draft.file} maxHeight={480} hasLineNumbers={false} />
            <HStack gap={2}>
              <Button
                label="Write it"
                variant="primary"
                onClick={() =>
                  void window.crewsync.git.changelog.write(heading, chosen, preview.basedOn ?? '').then(r => {
                    setPreview(null);
                    setNote({ok: r.ok, text: r.ok ? `${draft.file} is updated. Commit it when you're ready.` : (r.error ?? "That didn't work.")});
                    void load();
                  })
                }
              />
              <Button label="Not now" variant="ghost" onClick={() => setPreview(null)} />
            </HStack>
          </VStack>
        )}
      </Dialog>
    </VStack>
  );
}
