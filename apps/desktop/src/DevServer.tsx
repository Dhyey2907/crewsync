// The project's own dev server in the Preview terminal: started by hand, or by itself when the project opens.
// Every choice is for one project on this laptop, because starting it runs that project's code.
import {useCallback, useEffect, useRef, useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {Selector} from '@astryxdesign/core/Selector';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';

export type OpenIn = 'crew' | 'browser' | 'none';
export type DevPrefs = {auto: boolean; script: string; again: boolean; openIn: OpenIn};
const USUAL: DevPrefs = {auto: false, script: '', again: false, openIn: 'browser'};
const key = (dir: string) => `crewsync.dev-server.${dir.toLowerCase()}`;
const CHANGED = 'crewsync:dev-server';

export function devPrefs(dir: string): DevPrefs {
  try {
    return {...USUAL, ...(JSON.parse(localStorage.getItem(key(dir)) ?? '{}') as Partial<DevPrefs>)};
  } catch {
    return USUAL;
  }
}

const RESTARTS = 3;
const WITHIN = 5 * 60_000;
export type DevState = 'off' | 'starting' | 'running' | 'stopped';

export function useDevServer(dir: string | undefined, o: {show: () => void; say: (text: string) => void; showBrowser: () => void}) {
  const [state, setState] = useState<DevState>('off');
  const [url, setUrl] = useState<string | null>(null);
  const [run, setRun] = useState(0); // counts up with every start, also in the same terminal
  const place = useRef<OpenIn | null>(null); // started from the Browser: it opens there, whatever the setting
  const restarts = useRef<number[]>([]);
  const on = useRef(o);
  on.current = o;

  useEffect(() => {
    const off = window.crewsync.onPreviewUrl(u => {
      setUrl(u);
      setState(s => (s === 'off' ? s : 'running'));
      if (dir && (place.current ?? devPrefs(dir).openIn) === 'crew') on.current.showBrowser();
    });
    return () => void off();
  }, [dir]);

  // The terminal needs a moment to start its shell before the script can be typed in.
  useEffect(() => {
    if (!run || !dir) return;
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      const {script, openIn: usual} = devPrefs(dir);
      const openIn = place.current ?? usual;
      void window.crewsync.startPreview('preview', {script, openIn}).then(r => {
        if (!r.ok && tries <= 12 && r.error === 'The preview terminal is not running') return;
        clearInterval(t);
        on.current.say(r.ok ? 'Starting the app…' : (r.error ?? 'Could not start the app'));
        if (!r.ok) setState('off');
      });
    }, 500);
    return () => clearInterval(t);
  }, [run, dir]);

  const start = useCallback((byItself = false, openIn: OpenIn | null = null) => {
    place.current = openIn;
    setUrl(null);
    setState('starting');
    setRun(n => n + 1);
    if (!byItself && !openIn) on.current.show();
  }, []);
  const stop = useCallback(() => {
    setState('off'); // its terminal goes away, and everything that ran in it
    setUrl(null);
  }, []);

  // When it opens the project: only what this person switched on for it.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!dir || opened.current === dir) return;
    opened.current = dir;
    if (!devPrefs(dir).auto) return;
    void window.crewsync.devScripts().then(s => {
      if (!s.scripts.length) return;
      if (!s.isInstalled) return on.current.say("The app was not started: its packages aren't installed yet. Run npm install first.");
      start(true);
    });
  }, [dir, start]);

  // Has it stopped? The shell is waiting for a command again.
  useEffect(() => {
    if (!run || !dir || (state !== 'starting' && state !== 'running')) return;
    let idle = 0;
    const t = setInterval(() => {
      void window.crewsync.previewState('preview').then(p => {
        idle = p.isIdle ? idle + 1 : 0;
        if (idle < 2) return;
        clearInterval(t);
        setUrl(null);
        const recent = restarts.current.filter(at => at > Date.now() - WITHIN);
        if (devPrefs(dir).again && !p.byHand && recent.length < RESTARTS) {
          restarts.current = [...recent, Date.now()];
          on.current.say('The app stopped, so it was started again.');
          return start(true);
        }
        setState('stopped');
        on.current.say(p.byHand ? 'The app was stopped.' : recent.length >= RESTARTS ? `The app stopped ${RESTARTS + 1} times in a few minutes, so it stays off. The Preview terminal says why.` : 'The app stopped. The Preview terminal says why.');
      });
    }, 2000);
    return () => clearInterval(t);
  }, [run, dir, state === 'starting' || state === 'running', start]);

  return {state, url, isOn: state !== 'off', isBusy: state === 'starting' || state === 'running', start: (openIn?: OpenIn) => start(false, openIn ?? null), stop};
}

export function DevServerSettings({dir, dev}: {dir: string; dev: ReturnType<typeof useDevServer>}) {
  const [p, setP] = useState(() => devPrefs(dir));
  const [found, setFound] = useState<{scripts: string[]; usual: string | null; isInstalled: boolean} | null>(null);
  useEffect(() => void window.crewsync.devScripts().then(setFound), [dir]);
  const change = (c: Partial<DevPrefs>) => {
    const next = {...devPrefs(dir), ...c};
    localStorage.setItem(key(dir), JSON.stringify(next));
    setP(next);
    window.dispatchEvent(new Event(CHANGED));
  };
  if (!found) return null;
  if (!found.scripts.length) return <Text color="secondary">This project has no scripts in a package.json yet, so there is nothing to start.</Text>;
  return (
    <VStack gap={4}>
      <Switch label="Start it when I open this project" description="Runs the project's own script on this laptop, in the Preview terminal. Switch it on only for projects you trust." value={p.auto} onChange={v => change({auto: v})} />
      <Selector
        label="What to run"
        value={found.scripts.includes(p.script) ? p.script : ''}
        onChange={v => change({script: v ?? ''})}
        options={[{value: '', label: found.usual ? `The usual one (${found.usual})` : 'The usual one (dev or start)'}, ...found.scripts.map(s => ({value: s, label: `npm run ${s}`}))]}
      />
      <Selector
        label="When it is ready, open it"
        value={p.openIn}
        onChange={v => change({openIn: (v as OpenIn) ?? 'browser'})}
        options={[
          {value: 'crew', label: "In CrewSync's browser"},
          {value: 'browser', label: 'In my own browser'},
          {value: 'none', label: "Don't open it"},
        ]}
      />
      <Switch label="Start it again if it stops by itself" description={`At most ${RESTARTS} times in 5 minutes. Not when you stopped it yourself.`} value={p.again} onChange={v => change({again: v})} />
      {!found.isInstalled && <Text type="supporting" color="secondary">The project's packages aren't installed yet: run npm install in the terminal first.</Text>}
      <HStack gap={2}>
        {dev.isBusy ? <Button label="Stop the app" size="sm" onClick={dev.stop} /> : <Button label="Start the app" size="sm" onClick={() => dev.start()} />}
      </HStack>
    </VStack>
  );
}
