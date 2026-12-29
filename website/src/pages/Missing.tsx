import {PAGES} from '../data/site';
import {PageHead} from '../parts/Shell';
export default function Missing() {
  return <PageHead page="missing" title="Nobody has this page"><p>The link is old or has a typo in it.</p><div className="acts"><a className="btn main" href={PAGES.home.file}>Go to the start</a><a className="btn" href={PAGES.guide.file}>Open the guide</a></div></PageHead>;
}
