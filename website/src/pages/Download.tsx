import {Text} from '@astryxdesign/core/Text';
import {useEffect, useState} from 'react';
import {DOWNLOADS, PAGES, RELEASED, REPO} from '../data/site';
import {Down} from '../parts/icons';
import {PageHead} from '../parts/Shell';

export default function Download() {
  const [os, setOs] = useState<'windows' | 'mac' | 'phone' | null>(null);
  useEffect(() => { const u = navigator.userAgent; setOs(/Android|iPhone|iPad/.test(u) ? 'phone' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : null); }, []);
  const card = (k: keyof typeof DOWNLOADS, mine: boolean) => { const d = DOWNLOADS[k]; return <a key={k} className="dl" data-mine={mine || undefined} href={d.file}><span className="dl-name">{d.name}</span><span className="dl-detail">{d.detail}, {d.size}</span><span className="dl-go"><Down />Download</span></a>; };
  return (
    <>
      <PageHead page="download" title="Download CrewSync"><p>Version {RELEASED}. Free, with no account and no trial.{os === 'phone' && ' CrewSync runs on a laptop, so open this page there.'}</p></PageHead>
      <div className="wrap dls">{card('windows', os === 'windows')}{card('macArm', os === 'mac')}{card('macIntel', false)}</div>
      <p className="wrap note">On Linux you can <a href={`${PAGES.guide.file}#build`}>build it yourself</a>. That has not been tested. <a href={`${REPO}/releases`}>Older versions</a> are on GitHub.</p>
      <section className="wrap sec warn">
        <div><h2>Your computer will warn you, and what to press then</h2><p className="lead">The app is not signed with a paid certificate yet, so Windows and Mac don’t know who made it.</p></div>
        <div className="warns">
          <div className="wbox"><h3>On Windows</h3><div className="mock" aria-hidden="true"><b>Windows protected your PC</b><span className="mock-link"><i>More info</i></span><span className="mock-btns"><i className="press">Run anyway</i><i>Don’t run</i></span></div><p>Click <b>More info</b>, then <b>Run anyway</b>.</p></div>
          <div className="wbox"><h3>On a Mac</h3><div className="mock" aria-hidden="true"><b>Privacy &amp; Security</b><span>“CrewSync” was blocked to protect your Mac.</span><span className="mock-btns"><i className="press">Open Anyway</i></span></div><p>Open <b>System Settings</b>, then <b>Privacy &amp; Security</b>, and click <b>Open Anyway</b>.</p></div>
        </div>
      </section>
      <section className="wrap sec prose">
        <h2>You also need</h2><ul><li><a href="https://nodejs.org">Node.js</a></li><li><a href="https://claude.com/claude-code">Claude Code</a>, signed in to your own account. Gemini CLI works too.</li><li>At least one friend with the same</li></ul>
        <h2>Updates</h2><p>On Windows, CrewSync can update itself. On a Mac, come back here for a new version. Update around the same time as your friends, because older versions don’t know the newest messages.</p>
        <h2>Tested, and not yet tested</h2><p>CrewSync is built and tested on Windows, with up to three people at once, all on one network. Laptops on different networks should work, because everything goes through the relay, but nobody has tried it properly yet. The Mac version was built and opened by a test computer, but nobody has used it by hand on a real Mac yet. If you do, <a href={`${REPO}/issues`}>tell us how it went</a>.</p>
        <Text as="p" color="secondary">First time? <a href={PAGES.guide.file}>The guide</a> takes you to your first room.</Text>
      </section>
    </>
  );
}
