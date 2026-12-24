// Joins and leaves a call many times, to find one that connects without sound. Says how each one connected.
import {_electron as electron} from 'playwright-core';
import {btn, check, createRoom, finish, invite, join, makeApp, P, ROOT, standIn, until, wait} from './_g2-common.mjs';
const [A, B] = ['ana10', 'ben10'];
const sees = (w, t, ms = 9000) => w.win.getByText(t).first().waitFor({timeout: ms}).then(() => true, () => false);
const claude = standIn();
const open = async who => {
  const app = await electron.launch({executablePath: `${ROOT}/node_modules/electron/dist/electron.exe`, args: [`--user-data-dir=${ROOT}/test-folders/${who}/profile`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '.'], cwd: `${ROOT}/apps/desktop`,
    env: {...process.env, CREWSYNC_PROJECT: P(who), CREWSYNC_HOME: `${ROOT}/test-folders/${who}/home`, CREWSYNC_NO_OPEN: '1', ...claude}});
  const win = await app.firstWindow(); win.setDefaultTimeout(9000);
  await win.evaluate(() => { const O = window.RTCPeerConnection; window.pcs = []; window.RTCPeerConnection = class extends O { constructor(c) { super(c); this.t0 = performance.now(); this.log = []; window.pcs.push(this); for (const e of ['connectionstatechange', 'iceconnectionstatechange', 'signalingstatechange']) this.addEventListener(e, () => this.log.push(`${Math.round(performance.now() - this.t0)}:${e[0] === 'c' ? this.connectionState : e[0] === 'i' ? 'ice ' + this.iceConnectionState : this.signalingState}`)); } }; });
  return {who, app, win};
};
makeApp(A, 5404); makeApp(B, 5405);
const ana = await open(A), ben = await open(B);
await createRoom(ana, 'Ana'); await join(ben, 'Ben', await invite(ana));
const how = w => w.win.evaluate(async () => {
  const pc = window.pcs.at(-1); if (!pc) return 'no connection made';
  const s = [...(await pc.getStats()).values()], by = id => s.find(x => x.id === id);
  const kind = t => { const n = {}; for (const c of s.filter(x => x.type === t)) n[`${c.candidateType}/${c.protocol}`] = (n[`${c.candidateType}/${c.protocol}`] ?? 0) + 1; return JSON.stringify(n); };
  const pair = s.find(x => x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded');
  const inn = s.find(x => x.type === 'inbound-rtp' && x.kind === 'audio');
  return `n=${window.pcs.length} ${pc.connectionState} in=${inn?.packetsReceived ?? 0} via=${pair ? `${by(pair.localCandidateId)?.candidateType}>${by(pair.remoteCandidateId)?.candidateType}` : '-'} mine=${kind('local-candidate')} theirs=${kind('remote-candidate')} dir=${pc.getTransceivers().map(t => t.currentDirection)} log=${pc.log.join(' ')}`;
});
const N = Number(process.env.ROUNDS ?? 8);
for (let i = 1; i <= N; i++) {
  const [first, second] = i % 2 ? [ana, ben] : [ben, ana];
  await btn(first, i === 1 ? 'Start a call' : /Start a call|Join call/).click();
  await sees(first, 'In a call: only you so far');
  await btn(second, 'Join call').click();
  const t = Date.now();
  const got = w => w.win.evaluate(async () => { const pc = window.pcs.at(-1); return pc ? [...(await pc.getStats()).values()].some(x => x.type === 'inbound-rtp' && x.kind === 'audio' && x.packetsReceived > 20) : false; });
  const isOk = await until(async () => (await got(ana)) && (await got(ben)), 8000);
  check(`Round ${i}: sound both ways`, isOk, `${Date.now() - t} ms`);
  if (!isOk || i === 1) { console.log(`  ana ${await how(ana)}`); console.log(`  ben ${await how(ben)}`); }
  for (const w of [second, first]) await btn(w, 'Leave call').click();
  await wait(400);
}
await finish(ana, ben);
