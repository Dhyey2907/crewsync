import {NEVER, SENT} from '../data/more';
import {PAGES, REPO} from '../data/site';
import {Sharing} from '../parts/Sharing';
import {Check, Close} from '../parts/icons';
import {Finish, PageHead} from '../parts/Shell';

export default function Safety() {
  return (
    <>
      <PageHead page="safety" title="What leaves your laptop"><p>Nothing, until you make or join a room. After that, only what is on this page. The same list is in the app, under Room settings, with switches to turn parts off.</p></PageHead>
      <div className="wrap"><Sharing /></div>
      <section className="wrap sec lists">
        {SENT.map(([t, l], i) => <div key={t}><h2>{t}</h2><ul className="ticklist">{l.map(x => <li key={x}><Check />{x}</li>)}</ul></div>)}
        <div className="never"><h2>Never sent</h2><ul className="ticklist">{NEVER.map(x => <li key={x}><Close />{x}</li>)}</ul></div>
      </section>
      <section className="wrap sec prose">
        <div><h2>No check is perfect</h2><p>Text that looks like a password or a key is hidden before it is sent. No program can recognise every one, so don’t show secrets in a terminal that others can watch.</p></div>
        <div><h2>The relay</h2><p>Laptops can’t always reach each other directly, so a small relay on Cloudflare passes messages on. It keeps the room’s notes, tasks and chat for people who are away. Files pass through it too, but it keeps no copy of them. Calls go straight between your laptops. You can run your own relay: its address is a setting, and the code is <a href={`${REPO}/tree/main/packages/relay`}>on GitHub</a>.</p></div>
        <div><h2>Your AI and your plan</h2><p>Your AI runs on your laptop, signed in to your account. CrewSync never sees that sign-in and never uses anyone else’s. When a friend writes to your AI it uses your plan, so you are asked first and can set a daily limit.</p></div>
        <div><h2>Leaving</h2><p>Press Leave room at any time. Sharing stops at once, your claims are released and your files stay with you. The host can also close the room for everyone.</p></div>
        <div><h2>Not signed yet</h2><p>The installer has no paid certificate, so Windows and Mac warn about it. If you would rather check for yourself, <a href={REPO}>all the code is public</a> and you can <a href={`${PAGES.guide.file}#build`}>build it from source</a>.</p></div>
      </section>
      <Finish title="Share what you want, and nothing else" />
    </>
  );
}
