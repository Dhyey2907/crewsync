import {Collapsible} from '@astryxdesign/core/Collapsible';
import {useEffect, useRef, useState} from 'react';
import {GROUPS} from '../data/features';
import {FAQ, NEVER} from '../data/more';
import {PAGES} from '../data/site';
import {Film} from '../parts/Film';
import {Arrow} from '../parts/icons';
import {Preview, type PreviewHandle} from '../parts/Preview';
import {Finish, Header} from '../parts/Shell';
import {Line, Stage, type Tag} from '../parts/Heads';

const TRY: Array<[string, string, string]> = [
  ['Start Claude Code', 'Your AI', 'Press the button above the terminal. It is a demo session: ask it to round the trip total and it claims the file before it changes anything.'],
  ['Ask for a file Ben has', 'Your AI', 'Tell the demo to make the headings green. Ben has the stylesheet, so it asks Ben and waits.'],
  ['Change the project yourself', 'Files', 'Open a file and edit it, then start the dev server under Browser. The trip planner really runs.'],
  ['Write to Ben', 'Chat', 'Ben is a script here, but the vote, the replies and the reactions work.'],
  ['Pause sharing', 'Room settings', 'Turn off the first switch and look at the white head up there, which is you. It ducks, because nothing leaves your laptop any more.'],
];

const EVENING: Array<[string, boolean, boolean, string, string]> = [
  ['19:40', true, false, 'Ana makes a room', 'It has a code. Ana sends it to Ben.'],
  ['19:42', true, true, 'Ben types the code', 'Now both see each other, and so do their AIs.'],
  ['19:58', true, true, 'Ana’s AI starts on costs.mjs', 'The file is claimed for Ana. Nobody had to say so.'],
  ['20:03', true, true, 'Ben’s AI wants costs.mjs too', 'It is stopped and told who has the file. It takes the tests instead.'],
  ['20:21', true, true, 'Ana’s AI is done', 'The file is free again. With file sharing on, Ben already has the new version.'],
  ['20:30', false, true, 'Ana leaves the room', 'Sharing stops at once and Ana’s claims are given back. Ben and Ben’s AI carry on.'],
];

const STEPS: Array<[string, string]> = [
  ['Open CrewSync', 'Type a name and make a room. There is no account.'],
  ['Send the code', 'Press Invite. Your friend types the code and is in.'],
  ['Start your AIs', 'Each of you starts your own. They already know who is doing what.'],
];

export const Pair = ({a, b}: {a: boolean; b: boolean}) => <span className="pair" role="img" aria-label={a && b ? 'Both are in the room' : a ? 'Only Ana is in the room' : 'Only Ben is in the room'}><i data-on={a || undefined} /><i data-on={b || undefined} /></span>;

export default function Home() {
  const [who, setWho] = useState({ana: true, ben: false}), [tags, setTags] = useState<Tag[]>([]);
  const app = useRef<PreviewHandle>(null);
  // On a phone the preview opens on its own, so there Ben comes home without it.
  useEffect(() => {
    if (!matchMedia('(max-width: 899px)').matches) return;
    const t = setTimeout(() => { setWho({ana: true, ben: true}); setTags([{file: 'style.css', who: 'ben'}]); }, 1600);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <Stage className="hero">
        <Header page="home" />
        <div className="hero-text">
          <h1>Build one project with your friends, each with your own AI</h1>
          <p>CrewSync puts you, your friends and all your AIs in one room, so two AIs never write over the same file.</p>
          <div className="acts"><a className="btn main" href={PAGES.download.file}>Download CrewSync</a><a className="btn" href={PAGES.tour.file}>Watch the tour</a></div>
        </div>
        <Line ana={who.ana} ben={who.ben} tags={tags} />
        <Preview ref={app} onSaid={s => { if (s.who) setWho(s.who); if (s.tags) setTags(s.tags); }} />
      </Stage>

      <section className="wrap sec">
        <h2>Things to try up there</h2>
        <ul className="tries">{TRY.map(([t, page, d]) => <li key={t}><button type="button" onClick={() => app.current?.open(page)}><b>{t}</b><span>{d}</span><Arrow /></button></li>)}</ul>
      </section>

      <section className="wrap sec cols">
        <div><h2>One evening, two friends</h2><p className="lead">Ana and Ben are at home, each on their own laptop, and build a trip planner. This is what CrewSync does while they work.</p></div>
        <ol className="evening">{EVENING.map(([at, a, b, t, d]) => <li key={at}><time>{at}</time><Pair a={a} b={b} /><div><b>{t}</b><p>{d}</p></div></li>)}</ol>
      </section>

      <section className="wrap sec cols film-sec">
        <div><h2>What Ana saves, Ben has</h2><p className="lead">Files you save arrive on your friends’ laptops, with or without Git. Before anything of yours changes, CrewSync keeps a version you can go back to.</p><p className="lead">The recording is Ben’s screen while Ana adds a packing list and deletes an old file.</p></div>
        <Film name="files" ratio="634 / 790" alt="Ben’s list of project files: packing.md appears when Ana saves it, and old-ideas.md goes when Ana deletes it" />
      </section>

      <section className="wrap sec cols">
        <div><h2>What stays on your laptop</h2><p className="lead">Everything runs on your own machine. A small relay passes messages on between you, and you can stop sharing with one switch.</p><a className="more" href={PAGES.safety.file}>Everything that is sent<Arrow /></a></div>
        <ul className="plain">{NEVER.map(x => <li key={x}>{x}</li>)}</ul>
      </section>

      <section className="wrap sec">
        <h2>What else is in it</h2>
        <ul className="index">{GROUPS.map(g => <li key={g.id}><a href={`${PAGES.features.file}#${g.id}`}><b>{g.name}</b><span>{g.about}</span></a></li>)}</ul>
      </section>

      <section className="wrap sec cols">
        <div><h2>Your first room</h2><p className="lead">You also need <a href="https://claude.com/claude-code">Claude Code</a> signed in to your own account, and <a href="https://nodejs.org">Node.js</a>. <a href={PAGES.guide.file}>The guide</a> goes through it step by step.</p></div>
        <ol className="steps">{STEPS.map(([t, d]) => <li key={t}><b>{t}</b><p>{d}</p></li>)}</ol>
      </section>

      <section className="wrap sec cols">
        <h2>Questions</h2>
        <div className="faq">{FAQ.map(([q, a]) => <Collapsible key={q} defaultIsOpen={false} trigger={<span className="q">{q}</span>}><p className="a">{a}</p></Collapsible>)}</div>
      </section>

      <Finish />
    </>
  );
}
