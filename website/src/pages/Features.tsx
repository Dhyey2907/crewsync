import {Badge} from '@astryxdesign/core/Badge';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useEffect, useMemo, useState} from 'react';
import {FEATURE_COUNT, GROUPS} from '../data/features';
import {isComing} from '../data/site';
import {Finish, PageHead} from '../parts/Shell';

export default function Features() {
  const [find, setFind] = useState(''), [here, setHere] = useState(GROUPS[0]!.id);
  const shown = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return GROUPS.map(g => ({...g, items: g.items.filter(f => words.every(w => `${g.name} ${f.name} ${f.text}`.toLowerCase().includes(w)))})).filter(g => g.items.length);
  }, [find]);
  const count = shown.reduce((n, g) => n + g.items.length, 0);
  useEffect(() => {
    const w = new IntersectionObserver(list => list.forEach(e => e.isIntersecting && setHere(e.target.id)), {rootMargin: '-25% 0px -65% 0px'});
    document.querySelectorAll('.fgroup').forEach(e => w.observe(e));
    return () => w.disconnect();
  }, [shown]);
  return (
    <>
      <PageHead page="features" title="What CrewSync does"><p>{FEATURE_COUNT} things CrewSync does for a small crew. Turn off what you don’t use and it is gone from the screen.</p></PageHead>
      <div className="wrap fcols">
        <aside className="fside">
          <TextInput label="Find a feature" type="search" size="lg" value={find} onChange={setFind} placeholder="Try “undo” or “file”" />
          <p className="fcount" role="status">{find ? `${count} ${count === 1 ? 'match' : 'matches'}` : ''}</p>
          <nav aria-label="Parts">{shown.map(g => <a key={g.id} href={`#${g.id}`} aria-current={here === g.id ? 'true' : undefined}>{g.name}</a>)}</nav>
        </aside>
        <div className="flist" data-find={find ? "" : undefined}>
          {shown.map(g => (
            <section key={g.id} id={g.id} className="fgroup" aria-labelledby={`h-${g.id}`}>
              <div><h2 id={`h-${g.id}`}>{g.name}</h2><p className="fabout">{g.about}</p></div>
              <dl>{g.items.map(f => <div key={f.name} className="fitem"><dt>{f.name}{isComing(f.since) && <Badge label={`Coming in ${f.since}`} variant="neutral" />}</dt><dd>{f.text}{f.off && <small>Off until you switch it on.</small>}</dd></div>)}</dl>
            </section>
          ))}
          {!shown.length && <p className="lead">Nothing matches “{find}”. Try a shorter word, or <a href="https://github.com/Dhyey2907/crewsync/issues">suggest it on GitHub</a>.</p>}
        </div>
      </div>
      <Finish title="Try it with a friend" />
    </>
  );
}
