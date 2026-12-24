// Turns a canvas into a video file. The pictures are handed over one by one: a canvas that records itself stands
// still while the window is covered.
/** In Chromium, not in TypeScript's list yet. */
declare const MediaStreamTrackGenerator: new (o: {kind: 'video'}) => MediaStreamTrack & {writable: WritableStream<VideoFrame>};

export type Recorder = {add: () => Promise<void>; stop: () => Promise<{data: Uint8Array; kind: 'mp4' | 'webm'}>; ms: () => number};

export function recordCanvas(canvas: HTMLCanvasElement, bits: number): Recorder {
  const track = new MediaStreamTrackGenerator({kind: 'video'});
  const out = track.writable.getWriter();
  const type = ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t))!;
  const rec = new MediaRecorder(new MediaStream([track]), {mimeType: type, videoBitsPerSecond: bits});
  const parts: Blob[] = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const stopped = new Promise<void>(ok => (rec.onstop = () => ok()));
  rec.start(500);
  const from = performance.now();
  const add = async () => {
    const frame = new VideoFrame(canvas, {timestamp: Math.round((performance.now() - from) * 1000)});
    await out.write(frame).catch(() => frame.close());
  };
  return {
    ms: () => performance.now() - from,
    add,
    stop: async () => {
      // The last picture stays for a moment: what is handed over right before the end may not make it into the file.
      for (let i = 0; i < 3; i++) {
        await add();
        await new Promise(r => setTimeout(r, 120));
      }
      rec.stop();
      await stopped;
      void out.close().catch(() => {});
      track.stop();
      return {data: new Uint8Array(await new Blob(parts).arrayBuffer()), kind: type.startsWith('video/mp4') ? 'mp4' : 'webm'};
    },
  };
}
