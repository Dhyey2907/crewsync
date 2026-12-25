// The microphone in the message box: what you say becomes words in the box. Nothing is sent until you press send,
// and the sound stays on this laptop.
import {useEffect, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Selector} from '@astryxdesign/core/Selector';
import {Heading, Text} from '@astryxdesign/core/Text';
import {EngineDownload} from './CallNotesBar';
import {language, LANGUAGES, listen, restEngine, setLanguage} from './listen';

export default function TalkButton({heard, failed}: {heard: (text: string) => void; failed: (why: string) => void}) {
  const [isOn, setIsOn] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [lang, setLang] = useState(language);
  const stop = useRef<(() => void) | null>(null);
  const isStarting = useRef(false);
  const isGone = useRef(false);
  const tell = useRef({heard, failed});
  tell.current = {heard, failed};
  const end = () => {
    stop.current?.();
    stop.current = null;
    setIsOn(false);
    restEngine();
  };
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      stop.current?.();
      stop.current = null;
      restEngine();
    };
  }, []);
  const start = async () => {
    if (isStarting.current || stop.current) return;
    isStarting.current = true;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
      const close = () => mic.getTracks().forEach(t => t.stop());
      if (isGone.current) return close();
      const quiet = listen(mic, t => tell.current.heard(t), why => (tell.current.failed(why), end()));
      stop.current = () => (quiet(), close());
      setIsOn(true);
    } catch {
      tell.current.failed('CrewSync can not reach a microphone. Check that one is connected and that your system allows it.');
    } finally {
      isStarting.current = false;
    }
  };
  const press = async () => {
    if (isOn) return end();
    const has = await window.crewsync.calls.speechReady();
    setIsReady(has);
    if (has && localStorage.getItem('crewsync.speech-language')) return start();
    setIsAsking(true);
  };
  return (
    <>
      <Button label={isOn ? 'Stop talking' : 'Talk'} size="sm" variant={isOn ? 'secondary' : 'ghost'} onClick={() => void press()} />
      <Dialog isOpen={isAsking} onOpenChange={setIsAsking} width={460} padding={6}>
        <VStack gap={4}>
          <Heading level={3}>Talk to your AI</Heading>
          <Text>What you say appears in the box as words, for you to read and send. Your laptop works out the words itself: the sound is not kept and not sent anywhere.</Text>
          <Selector label="I speak" value={lang} onChange={l => l && (setLang(l), setLanguage(l))} options={LANGUAGES.map(l => ({value: l, label: l[0].toUpperCase() + l.slice(1)}))} />
          {!isReady && <EngineDownload about="This needs a free speech engine (Whisper, 80 MB, from Hugging Face), once. Call notes use the same one." onReady={() => void window.crewsync.calls.speechReady().then(setIsReady)} />}
          <HStack gap={2}>
            <Button
              label="Start talking"
              variant="primary"
              isDisabled={!isReady}
              onClick={() => {
                setLanguage(lang);
                setIsAsking(false);
                void start();
              }}
            />
            <Button label="Cancel" variant="ghost" onClick={() => setIsAsking(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
}
