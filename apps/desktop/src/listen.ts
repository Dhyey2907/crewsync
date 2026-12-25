// Your own microphone to words, on this laptop, while notes are being taken.
import {cleanSpeech, Pieces} from './callNotes';
import SpeechWorker from './speechWorker?worker';

export const LANGUAGES = ['english', 'hindi', 'gujarati', 'marathi', 'bengali', 'tamil', 'telugu', 'urdu', 'spanish', 'french', 'german', 'portuguese', 'arabic', 'chinese', 'japanese'];
const KEY = 'crewsync.speech-language';
export const language = () => (LANGUAGES.includes(localStorage.getItem(KEY) ?? '') ? localStorage.getItem(KEY)! : 'english');
export const setLanguage = (l: string) => localStorage.setItem(KEY, l);

let engine: {worker: Worker; waiting: Map<number, (text: string) => void>} | null = null;
let last = 0;
let users = 0; // a call that is written down and someone talking to their AI share one engine
async function start(failed: (why: string) => void) {
  if (engine) return engine;
  const files = await window.crewsync.calls.speechFiles();
  if (!files) return null;
  if (engine) return engine; // two at once
  const worker = new SpeechWorker();
  const mine = {worker, waiting: new Map<number, (text: string) => void>()};
  engine = mine;
  const fail = (why: string) => {
    console.error('speech engine', why);
    worker.terminate();
    if (engine === mine) engine = null;
    failed('The speech engine could not start, so what you say is not written down.');
  };
  worker.onerror = e => fail(e.message);
  worker.onmessage = (e: MessageEvent<{id?: number; text?: string; error?: string}>) => {
    const {id, text, error} = e.data;
    if (id === undefined) return error ? fail(error) : undefined;
    if (error) console.error('speech engine', error);
    mine.waiting.get(id)?.(text ?? '');
    mine.waiting.delete(id);
  };
  worker.postMessage({files});
  return mine;
}

/** Until the returned function is called. What was said before that still comes out in words. */
export function listen(mic: MediaStream, heard: (text: string) => void, failed: (why: string) => void): () => void {
  let isOver = false;
  let stop = () => {};
  users++;
  void start(failed).then(e => {
    if (!e || isOver) return;
    const audio = new AudioContext({sampleRate: 16000});
    const source = audio.createMediaStreamSource(mic);
    const ear = audio.createScriptProcessor(4096, 1, 1);
    const pieces = new Pieces();
    const toWords = (sound: Float32Array | null) => {
      if (!sound) return;
      const id = ++last;
      e.waiting.set(id, text => {
        const t = cleanSpeech(text);
        if (t) heard(t);
      });
      e.worker.postMessage({id, sound, language: language()}, [sound.buffer]);
    };
    ear.onaudioprocess = ev => toWords(pieces.push(new Float32Array(ev.inputBuffer.getChannelData(0))));
    source.connect(ear);
    ear.connect(audio.destination); // it plays nothing; without this Chromium does not run it
    stop = () => {
      ear.onaudioprocess = null;
      toWords(pieces.end());
      source.disconnect();
      void audio.close();
    };
  });
  return () => {
    if (isOver) return;
    isOver = true;
    users--;
    stop();
  };
}
/** The engine takes a few hundred MB of memory, so it goes once the call is over and the last words are out. */
export function restEngine() {
  const e = engine;
  if (!e || users) return;
  if (e.waiting.size) return void setTimeout(restEngine, 5000);
  e.worker.terminate();
  engine = null;
}
