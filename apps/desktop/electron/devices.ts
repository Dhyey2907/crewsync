// "Phone and tablet side by side": the app's own page is replaced by two frames with the same address, so sign-ins
// and cookies keep working and the project's code is not touched.
export const DEVICES = [
  {name: 'Phone', width: 390, height: 844},
  {name: 'Tablet', width: 820, height: 1180},
] as const;

/** Runs in the shown page. The flag stops it from running again for the page it just wrote. */
export const devicesScript = (dark: boolean) => `(() => {
  if (window.__crewsyncDevices) return;
  window.__crewsyncDevices = true;
  const url = location.href, devices = ${JSON.stringify(DEVICES)};
  window.stop();
  document.open(); document.write('<!doctype html><html><head><title></title></head><body></body></html>'); document.close();
  document.title = 'Phone and tablet';
  const set = (e, s) => (Object.assign(e.style, s), e);
  set(document.documentElement, {height: '100%'});
  set(document.body, {margin: '0', height: '100%', overflow: 'auto', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', gap: '24px', padding: '16px', boxSizing: 'border-box', background: '${dark ? '#262523' : '#efede8'}', color: '${dark ? '#d8d4cc' : '#4a4843'}', font: '13px system-ui, sans-serif'});
  const all = devices.map(d => {
    const box = document.createElement('div'), label = document.createElement('div'), hold = document.createElement('div'), frame = document.createElement('iframe');
    label.textContent = d.name + ', ' + d.width + ' by ' + d.height;
    set(label, {marginBottom: '8px'});
    frame.src = url; frame.title = d.name; frame.name = 'crewsync-' + d.name.toLowerCase();
    set(frame, {width: d.width + 'px', height: d.height + 'px', border: '0', background: '#fff', transformOrigin: '0 0', display: 'block'});
    set(hold, {overflow: 'hidden', borderRadius: '10px', outline: '1px solid ${dark ? '#4a4843' : '#cfcbc2'}'});
    hold.append(frame); box.append(label, hold); document.body.append(box);
    return {d, hold, frame};
  });
  const fit = () => {
    const wide = devices.reduce((n, d) => n + d.width, 0), tall = Math.max(...devices.map(d => d.height));
    const k = Math.max(0.2, Math.min(1, (innerWidth - 32 - 24 * (devices.length - 1)) / wide, (innerHeight - 64) / tall));
    for (const {d, hold, frame} of all) { frame.style.transform = 'scale(' + k + ')'; set(hold, {width: d.width * k + 'px', height: d.height * k + 'px'}); }
  };
  addEventListener('resize', fit); fit();
})()`;
