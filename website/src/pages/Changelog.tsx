import {RELEASES} from '../data/more';
import {isComing, REPO} from '../data/site';
import {Finish, PageHead} from '../parts/Shell';

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});
export default function Changelog() {
  return (
    <>
      <PageHead page="changelog" title="What’s new"><p>Every version so far, newest first.</p></PageHead>
      <ol className="wrap log">{RELEASES.map(r => (
        <li key={r.version}>
          <div className="log-side"><span className="log-v">{r.version}</span><span className="log-d">{isComing(r.version) ? 'Coming next' : r.date ? day(r.date) : ''}</span></div>
          <div><h2>{r.name}</h2><ul>{r.items.map(x => <li key={x}>{x}</li>)}</ul>{!isComing(r.version) && <a href={`${REPO}/releases/tag/v${r.version}`}>Full notes on GitHub</a>}</div>
        </li>))}</ol>
      <Finish title="Get the newest one" />
    </>
  );
}
