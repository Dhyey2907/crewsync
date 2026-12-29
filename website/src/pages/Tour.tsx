import {TextInput} from '@astryxdesign/core/TextInput';
import {useMemo, useRef, useState} from 'react';
import tour from '../data/tour.json';
import {Finish, PageHead} from '../parts/Shell';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function Marked({text, find}: {text: string; find: string}) {
  const i = find ? text.toLowerCase().indexOf(find.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + find.length)}</mark>{text.slice(i + find.length)}</>;
}

export default function Tour() {
  const film = useRef<HTMLVideoElement>(null), [now, setNow] = useState(0), [find, setFind] = useState('');
  const at = tour.reduce((k, c, i) => (now + 0.2 >= c.at ? i : k), 0), q = find.trim();
  const shown = useMemo(() => tour.map((c, i) => ({...c, i})).filter(c => !q || `${c.title} ${c.words}`.toLowerCase().includes(q.toLowerCase())), [q]);
  const go = (s: number) => {
    const v = film.current;
    if (!v) return;
    v.currentTime = s + 0.05;
    setNow(s + 0.05);
    void v.play().catch(() => {});
    const r = v.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) v.scrollIntoView({block: 'center', behavior: 'smooth'});
  };
  return (
    <>
      <PageHead page="tour" title="The whole app in 13 minutes"><p>Ana and Ben build a trip planner while a voice explains every part. Jump to the part you need, or read it instead.</p></PageHead>
      <div className="wrap tour">
        <div className="tour-film">
          <video ref={film} controls playsInline preload="metadata" poster="media/tour.webp" onTimeUpdate={e => setNow(e.currentTarget.currentTime)}><source src="media/tour.mp4" type="video/mp4" /><track kind="captions" src="media/tour.vtt" srcLang="en" label="English" /></video>
          <p className="tour-now" role="status">Part {at + 1} of {tour.length}: {tour[at]!.title}</p>
          <p className="note">Voice made with <a href="https://elevenlabs.io">ElevenLabs</a>. Long waits for an AI were cut, and the video says so where that happens.</p>
        </div>
        <div className="tour-side">
          <TextInput label="Search what is said" type="search" value={find} onChange={setFind} placeholder="Try “restore” or “vote”" />
          <ol className="chaps">
            {shown.map(c => (
              <li key={c.i}><button type="button" aria-current={c.i === at ? 'true' : undefined} onClick={() => go(c.at)}><span className="chap-t">{clock(c.at)}</span><span><b>{c.title}</b>{q && <small><Marked find={q} text={c.words} /></small>}</span></button></li>
            ))}
            {!shown.length && <li className="note">Nobody says “{q}” in the video.</li>}
          </ol>
        </div>
      </div>
      <section className="wrap sec"><h2>Read it instead</h2><div className="script">{tour.map(c => <section key={c.title}><h3><button type="button" onClick={() => go(c.at)}>{clock(c.at)}</button>{c.title}</h3><p>{c.words}</p></section>)}</div></section>
      <Finish title="Try it with a friend" />
    </>
  );
}
