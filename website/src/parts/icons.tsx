const Svg = ({d, fill}: {d: string; fill?: boolean}) => <svg className="ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
export const Arrow = () => <Svg d="M5 12h14M13 6l6 6-6 6" />;
export const Play = () => <Svg fill d="M7 4.6v14.8a1 1 0 0 0 1.5.86l12.2-7.4a1 1 0 0 0 0-1.72L8.5 3.74A1 1 0 0 0 7 4.6Z" />;
export const Menu = () => <Svg d="M4 8h16M4 16h16" />;
export const Close = () => <Svg d="M6 6l12 12M18 6L6 18" />;
export const Check = () => <Svg d="M5 12.5l4.5 4.5L19 7.5" />;
export const Down = () => <Svg d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />;
export const Copy = () => <Svg d="M9 9h10v11H9zM5 15V4h10" />;
/** Two windows with the light on. */
export const Mark = ({size = 24}: {size?: number}) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="var(--lamp)" d="M3 3h7v14H3zM14 3h7v14h-7zM1.500 19h10v2h-10zM12.500 19h10v2h-10z" /></svg>;