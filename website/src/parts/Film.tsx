import {useEffect, useRef} from 'react';
/** A short recording that plays once when it comes into view, and again when it is clicked. */
export function Film({name, alt, ratio}: {name: string; alt: string; ratio: string}) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const e = v.current;
    if (!e || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const w = new IntersectionObserver(([x]) => { if (x?.isIntersecting) { void e.play().catch(() => {}); w.disconnect(); } }, {threshold: 0.6});
    w.observe(e);
    return () => w.disconnect();
  }, []);
  const play = () => { if (v.current) { v.current.currentTime = 0; void v.current.play(); } };
  return <figure className="film"><video ref={v} style={{aspectRatio: ratio}} muted playsInline preload="none" poster={`media/${name}.webp`} aria-label={alt}><source src={`media/${name}.mp4`} type="video/mp4" /></video><figcaption><button type="button" onClick={play}>Play it again</button></figcaption></figure>;
}
