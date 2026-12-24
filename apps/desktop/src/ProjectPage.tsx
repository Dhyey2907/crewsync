// A simple page about the project: what was built and by whom. You choose what is on it, see it first, and save it
// as one file. CrewSync does not put it on the internet.
import {useEffect, useMemo, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {looksSecret, type RoomState} from '@crewsync/shared';
import {pageHtml, safeLink} from './pageFile';

type Built = {id: string; text: string; by: string};
/** What the room says was made: changes in plain words first, then finished tasks. */
export function builtFrom(state: RoomState | null): Built[] {
  const name = (id: string | undefined) => state?.members.find(m => m.id === id)?.name ?? '';
  const told = (state?.extras?.told ?? []).map(t => ({id: t.id, text: t.text, by: name(t.by), at: t.at}));
  const tasks = (state?.board ?? []).filter(t => t.status === 'done' && t.kind === 'task').map(t => ({id: t.id, text: t.title, by: name(t.owner), at: t.doneAt ?? t.at}));
  const seen = new Set<string>();
  return [...told, ...tasks]
    .filter(b => !looksSecret(b.text) && !seen.has(b.text.toLowerCase()) && !!seen.add(b.text.toLowerCase()))
    .sort((a, b) => b.at - a.at)
    .slice(0, 40)
    .map(({id, text, by}) => ({id, text, by}));
}

export default function ProjectPage({state}: {state: RoomState | null}) {
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState(state?.goal?.text ?? '');
  const [link, setLink] = useState('');
  const [hasNames, setHasNames] = useState(true);
  const [picture, setPicture] = useState<string | null>(null);
  const [hasPicture, setHasPicture] = useState(true);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [commits, setCommits] = useState<Built[]>([]);
  const [said, setSaid] = useState('');
  useEffect(() => {
    void window.crewsync.projects.page().then(p => setTitle(t => t || (p.current.split(/[\\/]/).pop() ?? '')));
    void window.crewsync.appTools.picture().then(setPicture);
    void window.crewsync.explore.growth().then(s => setCommits((s ?? []).slice(-20).reverse().filter(c => !looksSecret(c.text)).map((c, i) => ({id: `git${i}`, text: c.text, by: c.by}))));
  }, []);
  const fromRoom = useMemo(() => builtFrom(state), [state]);
  const built = fromRoom.length ? fromRoom : commits;
  const names = state ? state.members.filter(m => !m.hasLeft).map(m => m.name) : [...new Set(commits.map(c => c.by))];
  const html = pageHtml({
    title: title.trim() || 'Our project',
    about,
    link,
    people: hasNames ? names : [],
    built: built.filter(b => !left.has(b.id)).map(b => ({text: b.text, by: hasNames ? b.by : undefined})),
    picture: hasPicture ? picture : null,
    made: `Made in ${new Date().toLocaleDateString(undefined, {month: 'long', year: 'numeric'})}`,
  });
  const secret = [title, about, link].some(looksSecret);
  const save = async () => {
    const r = await window.crewsync.explore.savePage(html);
    if (r.ok) setSaid(`Saved as ${r.file}. It is one file: open it in any browser, send it, or put it on a website yourself.`);
    else if (r.error) setSaid(r.error);
  };
  return (
    <VStack gap={5} style={{maxWidth: 760}}>
      <Text color="secondary">One file that shows what you built and who made it. It stays on this laptop until you send it to someone.</Text>
      <TextInput label="Name" value={title} onChange={setTitle} />
      <TextArea label="What it is" rows={3} value={about} onChange={setAbout} placeholder="A few words for someone who has never seen it" />
      <TextInput label="Where to try it (optional)" value={link} onChange={setLink} placeholder="https://" status={link.trim() && !safeLink(link) ? {type: 'warning', message: 'This is not a web address, so it is left out'} : undefined} />
      <VStack gap={2}>
        <CheckboxInput label="Show who made it" description={names.join(', ')} value={hasNames} onChange={setHasNames} />
        <CheckboxInput label="Show a picture of the app" description={picture ? 'The page that is open in the Browser now' : 'Start your app in the Browser first, then come back here'} value={hasPicture && !!picture} isDisabled={!picture} onChange={setHasPicture} />
      </VStack>
      {built.length > 0 ? (
        <VStack gap={2}>
          <Text type="label">{fromRoom.length ? 'What you built' : 'What you built, from your Git history'}</Text>
          {built.map(b => (
            <CheckboxInput key={b.id} label={b.text} description={b.by} value={!left.has(b.id)} onChange={on => setLeft(s => { const n = new Set(s); if (on) n.delete(b.id); else n.add(b.id); return n; })} />
          ))}
        </VStack>
      ) : (
        <Text color="secondary">Finished tasks and changes in plain words show up here for you to pick from.</Text>
      )}
      <Text type="label">How it looks</Text>
      {/* Without allow-scripts nothing in it can run; in a process of its own it stayed blank. */}
      <iframe title="How the page looks" sandbox="allow-same-origin" srcDoc={html} style={{width: '100%', height: 460, border: '1px solid var(--color-border)', borderRadius: 'var(--radius-container)'}} />
      {secret && <Text color="secondary">Something you wrote looks like a password or a key. Take it out first.</Text>}
      <HStack gap={2}>
        <Button label="Save the page…" variant="primary" isDisabled={secret} onClick={() => void save()} />
      </HStack>
      {said && <Text type="supporting" color="secondary" style={{overflowWrap: 'anywhere'}}>{said}</Text>}
    </VStack>
  );
}
