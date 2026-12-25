// Speech to text, next to the window so nothing stutters. It gets its files from the window and never goes online.
import {env, pipeline, type AutomaticSpeechRecognitionPipeline} from '@huggingface/transformers';

let files: Record<string, Uint8Array> = {};
env.allowLocalModels = false;
env.useBrowserCache = false;
env.useCustomCache = true;
const nameOf = (key: unknown) => Object.keys(files).find(f => String((key as Request)?.url ?? key).endsWith(`/${f}`));
env.customCache = {
  match: async (key: unknown) => {
    const name = nameOf(key);
    return name ? new Response(files[name] as BodyInit, {headers: {'content-length': String(files[name].length)}}) : undefined;
  },
  put: async () => {},
} as unknown as Cache;
env.fetch = (async () => new Response(null, {status: 404})) as typeof fetch;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

let engine: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<{files?: Record<string, Uint8Array>; id?: number; sound?: Float32Array; language?: string}>) => {
  const m = e.data;
  if (m.files) {
    files = m.files;
    engine = pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {device: 'wasm', dtype: 'q8'}) as Promise<AutomaticSpeechRecognitionPipeline>;
    engine.then(() => ((files = {}), self.postMessage({ready: true})), err => self.postMessage({error: String(err)}));
    return;
  }
  queue = queue.then(async () => {
    try {
      const r = (await (await engine!)(m.sound!, {language: m.language, task: 'transcribe'})) as {text: string};
      self.postMessage({id: m.id, text: r.text});
    } catch (err) {
      self.postMessage({id: m.id, text: '', error: String(err)});
    }
  });
};
