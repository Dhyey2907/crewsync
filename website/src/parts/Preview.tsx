// The app itself, usable, in a frame. It loads once the page is quiet, and tells the heads above it who is in the room.
import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import type {Tag} from './Heads';

export type Said = {who?: {ana: boolean; ben: boolean}; tags?: Tag[]; ready?: boolean};
export type PreviewHandle = {open: (page: string) => void};
export const PREVIEW = 'preview/index.html';

export const Preview = forwardRef<PreviewHandle, {onSaid: (s: Said) => void}>(function Preview({onSaid}, handle) {
  const frame = useRef<HTMLIFrameElement>(null), box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string>(), [isReady, setIsReady] = useState(false), [run, setRun] = useState(0);
  const waiting = useRef<string | null>(null), said = useRef(onSaid);
  said.current = onSaid;

  useEffect(() => {
    // On a phone the app is far too wide to use in the page; there it opens on its own.
    if (matchMedia('(max-width: 899px)').matches) return;
    const start = () => setSrc(PREVIEW);
    const saver = (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData;
    if (saver) return;
    if (document.readyState === 'complete') { const t = setTimeout(start, 300); return () => clearTimeout(t); }
    const on = () => setTimeout(start, 300);
    addEventListener('load', on, {once: true});
    return () => removeEventListener('load', on);
  }, []);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.crewsync) return;
      const s = e.data.crewsync as Said;
      if (s.ready) {
        setIsReady(true);
        if (waiting.current) frame.current?.contentWindow?.postMessage({open: waiting.current}, '*');
        waiting.current = null;
      }
      said.current(s);
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, []);

  useImperativeHandle(handle, () => ({
    open: page => {
      if (matchMedia('(max-width: 899px)').matches) return void location.assign(PREVIEW);
      box.current?.scrollIntoView({block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
      if (isReady) frame.current?.contentWindow?.postMessage({open: page}, '*');
      else { waiting.current = page; setSrc(PREVIEW); }
    },
  }), [isReady]);

  const again = () => { setIsReady(false); said.current({who: {ana: true, ben: false}, tags: []}); setRun(n => n + 1); setSrc(PREVIEW); };
  return (
    <div className="preview" ref={box}>
      <div className="preview-box" data-ready={isReady || undefined}>
        <img src="media/preview.webp" width="1240" height="760" alt="CrewSync with a project called Trip planner open: the terminal in the middle, pages and people on the left" fetchPriority="high" />
        {src && <iframe key={run} ref={frame} src={src} title="CrewSync, usable, with a pretend project" />}
        <a className="btn preview-open" href={PREVIEW}>Open the preview</a>
      </div>
      <div className="preview-note">
        <p>This is the real app on a pretend project. Click anything. Nothing is connected, and it forgets everything when you leave.</p>
        <p className="preview-acts"><button type="button" onClick={again}>Start again</button><a href={PREVIEW}>Open full size</a></p>
      </div>
    </div>
  );
});
