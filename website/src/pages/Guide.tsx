import {Button} from '@astryxdesign/core/Button';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {useEffect, useState, type ReactNode} from 'react';
import {TROUBLE} from '../data/more';
import {PAGES, REPO} from '../data/site';
import {Copy} from '../parts/icons';
import {Finish, PageHead} from '../parts/Shell';

function Code({text}: {text: string}) {
  const [done, setDone] = useState(false);
  return <div className="code"><code>{text}</code><Button label={done ? 'Copied' : 'Copy'} icon={<Copy />} size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); })} /></div>;
}
const PARTS: Array<[string, string, ReactNode]> = [
  ['need', 'What you need', <><p>Two things, both free to install. Do this on each laptop.</p><ul><li><a href="https://nodejs.org">Node.js</a>, the version marked LTS.</li><li><a href="https://claude.com/claude-code">Claude Code</a>, signed in to your own account. Type <code>claude</code> in a terminal once to check that it starts. Gemini CLI works too.</li></ul></>],
  ['install', 'Install CrewSync', <><p>Get it from the <a href={PAGES.download.file}>download page</a> and open it. It is not signed yet, so your computer warns you. The download page shows what to press.</p><p>CrewSync makes a folder called CrewSync for your projects. Every project you make or join gets its own folder in there. You can pick another place in App settings.</p></>],
  ['room', 'Make a room', <><p>Click the project’s name at the top left and press <b>New project</b>, or open a folder you already have. Then press <b>Create a room</b>. Before you do, CrewSync lists what the others will see.</p></>],
  ['invite', 'Invite a friend', <><p>Press <b>Invite</b> and send the code any way you like. Your friend presses <b>Join with a code</b> on their laptop. Each code works once and expires after 24 hours, so make a new one for each person.</p></>],
  ['ai', 'Start your AI', <><p>On the page <b>Your AI</b>, press <b>Start Claude Code</b>. Type in the terminal, or in the message box under it. Your AI already knows who is in the room and what has been decided.</p><p>When it starts on a file, that file is claimed for you. When it stops to ask for your OK, you get a notice.</p></>],
  ['share', 'Share the files', <><p>Open <b>Files</b>, then <b>File sharing</b>, and switch it on. What you save now arrives on your friends’ laptops. If you would rather use Git, leave it off and use the Git page.</p></>],
  ['habits', 'Working well together', <><ul><li>Put what you want on the board before you start. Everyone, and every AI, can see it.</li><li>Write decisions in Notes. Every AI reads them before it starts, so you explain things once.</li><li>Trying something risky? Use Practice. Your AI works on a copy and you choose what comes back.</li><li>Got it wrong? Undo and look back lists every change your AI made.</li></ul></>],
];

export default function Guide() {
  const [here, setHere] = useState('need');
  useEffect(() => {
    const w = new IntersectionObserver(list => list.forEach(e => e.isIntersecting && setHere(e.target.id)), {rootMargin: '-20% 0px -70% 0px'});
    document.querySelectorAll('.gpart').forEach(e => w.observe(e));
    return () => w.disconnect();
  }, []);
  const toc: Array<[string, string]> = [...PARTS.map(([id, t]) => [id, t] as [string, string]), ['trouble', 'When something goes wrong'], ['build', 'Build it yourself']];
  return (
    <>
      <PageHead page="guide" title="Set up CrewSync and make a room"><p>Set it up once on each laptop. After that, joining a project takes a code.</p></PageHead>
      <div className="wrap fcols">
        <aside className="fside"><nav aria-label="On this page">{toc.map(([id, t]) => <a key={id} href={`#${id}`} aria-current={here === id ? 'true' : undefined}>{t}</a>)}</nav></aside>
        <div className="prose glist">
          {PARTS.map(([id, t, body]) => <section key={id} id={id} className="gpart"><h2>{t}</h2>{body}</section>)}
          <section id="trouble" className="gpart"><h2>When something goes wrong</h2><div className="faq">{TROUBLE.map(([q, a]) => <Collapsible key={q} defaultIsOpen={false} trigger={<span className="q">{q}</span>}><p className="a">{a}</p></Collapsible>)}</div><p>Still stuck? <a href={`${REPO}/issues`}>Ask on GitHub</a>.</p></section>
          <section id="build" className="gpart"><h2>Build it yourself</h2><p>You need Git and Node.js.</p><Code text={`git clone ${REPO}.git`} /><Code text="cd crewsync" /><Code text="npm install" /><Code text="npm run dist -w @crewsync/desktop" /><p>The installer is then in <code>apps/desktop/release</code>. On a Mac, use <code>dist:mac</code> in the last command.</p></section>
        </div>
      </div>
      <Finish />
    </>
  );
}
