// Voice calls and screen sharing, straight between the laptops in a room (WebRTC, encrypted). The room only passes
// along what two laptops need to find each other. A free public helper tells each laptop its own outside address;
// no sound or picture goes through it.
import type {CallMessage} from '@crewsync/shared';

export const HELPER = 'stun:stun.cloudflare.com:3478';
export type CallView = {
  isIn: boolean;
  isMuted: boolean;
  /** No microphone, or not allowed: you can still listen. */
  noMic: string | null;
  /** Everyone else who is in the call. */
  others: string[];
  /** How far each connection is. */
  links: Record<string, RTCPeerConnectionState>;
  screens: Record<string, MediaStream>;
  sounds: Record<string, MediaStream>;
  myScreen: MediaStream | null;
};
type Link = {text: RTCDataChannel; pc: RTCPeerConnection; isOffering: boolean; ignores: boolean; candidates: RTCIceCandidateInit[]; screen: RTCRtpSender | null; timer?: ReturnType<typeof setTimeout>};
type Media = {mic: () => Promise<MediaStream>; screen: () => Promise<MediaStream>};

export class Call {
  view: CallView = {isIn: false, isMuted: false, noMic: null, others: [], links: {}, screens: {}, sounds: {}, myScreen: null};
  /** Words for or from the others in the call, straight between the laptops. */
  onText: ((from: string, text: string) => void) | null = null;
  onReached: ((id: string) => void) | null = null;
  private links = new Map<string, Link>();
  private inCall = new Set<string>();
  private mic: MediaStream | null = null;
  private run = 0;

  constructor(
    private me: string,
    private send: (m: CallMessage, to?: string) => void,
    private changed: (v: CallView) => void,
    private media: Media,
  ) {}

  private set(v: Partial<CallView>) {
    this.view = {...this.view, ...v, others: [...this.inCall]};
    this.changed(this.view);
  }

  get microphone() {
    return this.mic;
  }
  tell(text: string, to?: string) {
    for (const [id, l] of this.links) if ((!to || to === id) && l.text.readyState === 'open') l.text.send(text);
  }

  /** The room connection is up (again). */
  connected() {
    this.send({kind: 'call', step: 'who'});
    if (this.view.isIn) this.send({kind: 'call', step: 'in'});
  }

  async join() {
    if (this.view.isIn) return;
    const run = ++this.run;
    this.set({isIn: true, isMuted: false, noMic: null});
    try {
      const mic = await this.media.mic();
      if (run !== this.run) return mic.getTracks().forEach(t => t.stop()); // left again meanwhile
      this.mic = mic;
      // Someone joined while the microphone was being asked for: they get the sound too.
      for (const l of this.links.values()) if (!l.pc.getSenders().some(x => x.track?.kind === 'audio')) l.pc.addTrack(mic.getAudioTracks()[0], mic);
    } catch (e) {
      if (run !== this.run) return;
      this.set({noMic: (e as Error).name === 'NotFoundError' ? 'No microphone found' : 'The microphone is not available'});
    }
    this.send({kind: 'call', step: 'in'});
    for (const id of this.inCall) this.link(id);
    this.set({});
  }

  leave() {
    if (!this.view.isIn) return;
    this.run++;
    this.send({kind: 'call', step: 'out'});
    for (const id of [...this.links.keys()]) this.unlink(id);
    this.mic?.getTracks().forEach(t => t.stop());
    this.mic = null;
    this.view.myScreen?.getTracks().forEach(t => t.stop());
    this.set({isIn: false, isMuted: false, noMic: null, myScreen: null, screens: {}, sounds: {}, links: {}});
  }

  mute(isMuted: boolean) {
    this.mic?.getAudioTracks().forEach(t => (t.enabled = !isMuted));
    this.set({isMuted});
  }

  async shareScreen(): Promise<string | null> {
    if (!this.view.isIn || this.view.myScreen) return null;
    const run = this.run;
    let screen: MediaStream;
    try {
      screen = await this.media.screen();
    } catch {
      return 'The window could not be shared';
    }
    if (run !== this.run) return (screen.getTracks().forEach(t => t.stop()), null);
    const track = screen.getVideoTracks()[0];
    track.contentHint = 'detail'; // sharp text matters more than smooth movement
    track.onended = () => this.stopScreen(); // the window was closed
    this.set({myScreen: screen});
    for (const l of this.links.values()) l.screen = l.pc.addTrack(track, screen);
    return null;
  }

  stopScreen() {
    const s = this.view.myScreen;
    if (!s) return;
    s.getTracks().forEach(t => t.stop());
    for (const l of this.links.values()) {
      if (l.screen) l.pc.removeTrack(l.screen);
      l.screen = null;
    }
    this.set({myScreen: null});
  }

  /** Who is still in the room; the rest are out of the call too. */
  present(ids: string[]) {
    for (const id of [...this.inCall]) if (!ids.includes(id)) this.gone(id);
  }
  private gone(id: string) {
    this.inCall.delete(id);
    this.unlink(id);
    this.set({});
  }

  async onPeer(from: string, m: CallMessage) {
    if (from === this.me) return;
    if (m.kind === 'call') {
      if (m.step === 'who') {
        if (this.view.isIn) this.send({kind: 'call', step: 'in'}, from);
      } else if (m.step === 'out') this.gone(from);
      else {
        const isNew = !this.inCall.has(from);
        this.inCall.add(from);
        // Both sides may start; the one that gives way is settled by their ids.
        const state = this.links.get(from)?.pc.connectionState;
        // They came back after a lost connection: the old line is dead.
        if (state === 'failed' || state === 'disconnected' || state === 'closed') this.unlink(from);
        if (this.view.isIn && (isNew || !this.links.has(from))) this.link(from);
        this.set({});
      }
      return;
    }
    if (!this.view.isIn) return;
    if (!this.inCall.has(from)) this.inCall.add(from);
    let l = this.link(from);
    try {
      if (m.description) {
        const d = m.description as RTCSessionDescriptionInit;
        const clash = d.type === 'offer' && (l.isOffering || l.pc.signalingState !== 'stable');
        l.ignores = clash && this.me > from;
        if (l.ignores) return;
        if (clash && !l.pc.currentRemoteDescription) {
          // Both started at once and ours gives way. Taking back a first offer can leave the connection without any
          // address to try, silent for good, so this side begins with a new one.
          this.unlink(from);
          l = this.link(from);
        }
        try {
          await l.pc.setRemoteDescription(d);
        } catch (e) {
          // Their app started a new line and ours can't follow: start anew as well.
          if (d.type !== 'offer' || this.links.get(from) !== l) throw e;
          this.unlink(from);
          l = this.link(from);
          await l.pc.setRemoteDescription(d);
        }
        for (const c of l.candidates.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
        if (d.type === 'offer') {
          await l.pc.setLocalDescription();
          this.sendDescription(from, l.pc);
        }
      } else if (m.candidate) {
        if (l.pc.remoteDescription && !l.ignores) await l.pc.addIceCandidate(m.candidate as RTCIceCandidateInit).catch(() => {});
        else if (!l.ignores) l.candidates.push(m.candidate as RTCIceCandidateInit);
      }
    } catch {
      // An answer to a question we no longer ask; the next round settles it.
    }
  }

  private sendDescription(to: string, pc: RTCPeerConnection) {
    const d = pc.localDescription;
    if (d) this.send({kind: 'call-signal', description: {type: d.type, sdp: d.sdp}}, to);
  }

  private link(id: string): Link {
    const old = this.links.get(id);
    if (old) return old;
    const pc = new RTCPeerConnection({iceServers: [{urls: HELPER}]});
    const words = pc.createDataChannel('words', {negotiated: true, id: 1});
    words.onopen = () => this.links.get(id)?.text === words && this.onReached?.(id);
    words.onmessage = e => typeof e.data === 'string' && e.data.length < 10_000 && this.links.get(id)?.text === words && this.onText?.(id, e.data);
    const l: Link = {text: words, pc, isOffering: false, ignores: false, candidates: [], screen: null};
    this.links.set(id, l);
    const isCurrent = () => this.links.get(id) === l;
    pc.onnegotiationneeded = async () => {
      try {
        l.isOffering = true;
        await pc.setLocalDescription();
        if (isCurrent()) this.sendDescription(id, pc);
      } catch {
        // closed meanwhile
      } finally {
        l.isOffering = false;
      }
    };
    pc.onicecandidate = e => e.candidate && isCurrent() && this.send({kind: 'call-signal', candidate: e.candidate.toJSON() as Record<string, unknown>}, id);
    pc.ontrack = e => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      const key = e.track.kind === 'video' ? 'screens' : 'sounds';
      this.set({[key]: {...this.view[key], [id]: stream}});
      const drop = () => {
        if (this.view[key][id] !== stream) return;
        const {[id]: _, ...rest} = this.view[key];
        this.set({[key]: rest});
      };
      stream.onremovetrack = drop;
      e.track.onended = drop;
    };
    pc.onconnectionstatechange = () => {
      if (!isCurrent()) return;
      this.set({links: {...this.view.links, [id]: pc.connectionState}});
      if (pc.connectionState === 'failed') pc.restartIce();
    };
    // Without a microphone we still ask for the other's sound.
    const mic = this.mic?.getAudioTracks()[0];
    if (mic) pc.addTrack(mic, this.mic!);
    else pc.addTransceiver('audio', {direction: 'recvonly'});
    const screen = this.view.myScreen?.getVideoTracks()[0];
    if (screen) l.screen = pc.addTrack(screen, this.view.myScreen!);
    return l;
  }

  private unlink(id: string) {
    const l = this.links.get(id);
    if (!l) return;
    this.links.delete(id);
    l.pc.close();
    const without = <T>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));
    this.set({links: without(this.view.links), screens: without(this.view.screens), sounds: without(this.view.sounds)});
  }
}
