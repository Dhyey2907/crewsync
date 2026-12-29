import {Button} from '@astryxdesign/core/Button';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {NAV, NAV_NAMES, PAGES, RELEASED, REPO, type PageId} from '../data/site';
import {Close, Mark, Menu} from './icons';
import {Roofs} from './Street';

export function Header({page}: {page: PageId}) {
  const [isOpen, setIsOpen] = useState(false), menu = useRef<HTMLDialogElement>(null);
  useEffect(() => { const m = menu.current; if (isOpen) m?.showModal(); else m?.close(); }, [isOpen]);
  return (
    <header className="top">
      <div className="wrap top-in">
        <a className="brand" href={PAGES.home.file} aria-label="CrewSync, home"><Mark /><span>CrewSync</span></a>
        <nav className="top-nav" aria-label="Pages">
          {NAV.map(id => <a key={id} href={PAGES[id].file} aria-current={page === id ? 'page' : undefined}>{NAV_NAMES[id]}</a>)}
        </nav>
        <div className="top-end">
          <a className="gh" href={REPO}>GitHub</a>
          <a className="btn small" href={PAGES.download.file}>Download</a>
          <span className="burger"><Button label="Open the menu" isIconOnly icon={<Menu />} variant="ghost" onClick={() => setIsOpen(true)} /></span>
        </div>
      </div>
      <dialog ref={menu} className="menu" aria-label="Menu" onClose={() => setIsOpen(false)}>
        <div className="menu-top"><Mark /><Button label="Close the menu" isIconOnly icon={<Close />} variant="ghost" onClick={() => setIsOpen(false)} /></div>
        <nav aria-label="All pages">{(['home', ...NAV, 'changelog', 'download'] as PageId[]).map(id => <a key={id} href={PAGES[id].file} aria-current={page === id ? 'page' : undefined}>{NAV_NAMES[id]}</a>)}<a href={REPO}>GitHub</a></nav>
      </dialog>
    </header>
  );
}

const COLUMNS: Array<[string, Array<[string, string]>]> = [
  ['App', [['Features', PAGES.features.file], ['Video tour', PAGES.tour.file], ['What’s new', PAGES.changelog.file], ['Download', PAGES.download.file]]],
  ['Help', [['Guide', PAGES.guide.file], ['When something goes wrong', `${PAGES.guide.file}#trouble`], ['What leaves your laptop', PAGES.safety.file], ['Report a problem', `${REPO}/issues`]]],
  ['Code', [['GitHub', REPO], ['All releases', `${REPO}/releases`], ['MIT licence', `${REPO}/blob/main/LICENSE`]]],
];

function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand"><a className="brand" href={PAGES.home.file}><Mark /><span>CrewSync</span></a><Text as="p" color="secondary">Version {RELEASED}, free and open source</Text></div>
        {COLUMNS.map(([name, links]) => <nav key={name} aria-label={name}><Text as="p" weight="semibold">{name}</Text><ul>{links.map(([t, h]) => <li key={t}><Link href={h} color="secondary">{t}</Link></li>)}</ul></nav>)}
      </div>
      <div className="wrap foot-end"><Text as="p" type="supporting" color="secondary">CrewSync is an independent project. It is not made by or connected to Anthropic or Google, and it never uses anyone’s account but your own. This site has no cookies and no tracking.</Text></div>
    </footer>
  );
}

export function Shell({page, children}: {page: PageId; children: ReactNode}) {
  return <><a className="skip" href="#main">Skip to the content</a><main id="main" data-of={page}>{children}</main><Footer /></>;
}

/** The last thing on most pages: the same street, later that evening. */
export function Finish({title = 'Make a room and send a friend the code'}: {title?: string}) {
  return (
    <section className="finish night" aria-label="Get CrewSync">
      <div className="wrap finish-in"><h2>{title}</h2><div className="acts"><a className="btn main" href={PAGES.download.file}>Download CrewSync</a><a className="btn" href={PAGES.guide.file}>Read the guide</a></div></div>
      <Roofs />
    </section>
  );
}

export function PageHead({page, title, children}: {page: PageId; title: ReactNode; children?: ReactNode}) {
  return <div className="phead night"><Header page={page} /><div className="wrap phead-in"><h1>{title}</h1>{children}</div><Roofs /></div>;
}
