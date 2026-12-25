// The tour for someone new: a small card that goes along the places that matter. Nothing is blocked while it is
// open, and it can be closed at any step and shown again from App settings.
import {useEffect, useLayoutEffect, useState, type CSSProperties} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Layout';
import {Heading, Text} from '@astryxdesign/core/Text';
import {useLaptopSettings} from './Look';

type Step = {at?: string; go?: string; title: string; text: string};
const STEPS: Step[] = [
  {title: 'Welcome to CrewSync', text: "You and your friends work on one project here, each with their own AI on their own laptop. This short tour shows where things are."},
  {at: 'room', go: 'room', title: 'The room', text: 'Create a room for this project and invite your friends, or type the code they sent you. Then you see here who is working on what.'},
  {at: 'ai', go: 'ai', title: 'Your AI', text: "Your AI runs in a terminal on your own laptop and your own plan. Start it with the button above the terminal, and write to it in the box below."},
  {at: 'starter', go: 'ai', title: 'The starter prompt', text: 'After you start your AI, copy this prompt and paste it in first. It tells your AI how CrewSync works, who is here and how to work with the others.'},
  {at: 'chat', go: 'chat', title: 'Chat', text: "Write to everyone, to one person, or to an AI: pick who it is for under To. Drop pictures anywhere in the window to add them."},
  {at: 'terminals', go: 'terminals', title: "Teammates' terminals", text: "Watch a friend's AI work, live. Make the text larger, drag a terminal taller, or let it fill the window."},
  {at: 'board', go: 'board', title: 'The board', text: 'Tasks and bugs for the whole crew. Your AI can take one and tick it off when it is done.'},
  {at: 'sharing', title: 'You decide what is shared', text: 'Room settings show everything that is shared and let you switch it off or leave, at any moment. Passwords and .env files never go out.'},
];

const outline: CSSProperties = {position: 'fixed', zIndex: 40, pointerEvents: 'none', border: '2px solid var(--color-accent)', borderRadius: 'var(--radius-element)'};
const WIDTH = 360;

export default function Tour({onGo}: {onGo: (page: string) => void}) {
  const [settings, change] = useLaptopSettings();
  const isDue = !!settings?.tour;
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const s = STEPS[step];
  useEffect(() => {
    if (isDue) setStep(0);
  }, [isDue]);
  useEffect(() => {
    if (isDue && s.go) onGo(s.go);
  }, [isDue, step]);
  // The place can move while it is shown: a page opens, the window changes size.
  useLayoutEffect(() => {
    if (!isDue) return;
    const look = () => {
      const r = s.at ? document.querySelector(`[data-tour="${s.at}"]`)?.getBoundingClientRect() : undefined;
      setBox(old => (!r || !r.width ? null : old && old.x === r.x && old.y === r.y && old.width === r.width && old.height === r.height ? old : r));
    };
    look();
    const t = setInterval(look, 200);
    return () => clearInterval(t);
  }, [isDue, step]);
  const close = () => change({tour: false});
  useEffect(() => {
    if (!isDue) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as Element | null)?.closest?.('.xterm') && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [isDue]);
  if (!isDue) return null;
  const isLast = step === STEPS.length - 1;
  const place: CSSProperties = !box
    ? {left: '50%', top: '50%', transform: 'translate(-50%, -50%)'}
    : box.right + WIDTH + 24 < innerWidth
      ? {left: box.right + 14, top: Math.max(12, Math.min(box.top - 8, innerHeight - 260))}
      : {left: Math.max(12, Math.min(box.left, innerWidth - WIDTH - 12)), ...(box.bottom + 260 < innerHeight ? {top: box.bottom + 12} : {bottom: innerHeight - box.top + 12})};
  return (
    <>
      {box && <div style={{...outline, left: box.left - 3, top: box.top - 3, width: box.width + 6, height: box.height + 6}} />}
      <div role="dialog" aria-label="Tour" data-over-browser style={{position: 'fixed', zIndex: 41, width: WIDTH, maxWidth: 'calc(100vw - 24px)', boxShadow: 'var(--shadow-high)', borderRadius: 'var(--radius-container)', ...place}}>
        <Card padding={5}>
          <VStack gap={3}>
            <VStack gap={2} aria-live="polite">
              <Heading level={3}>{s.title}</Heading>
              <Text>{s.text}</Text>
            </VStack>
            <HStack gap={2} vAlign="center">
              <Text type="supporting" color="secondary">
                {`${step + 1} of ${STEPS.length}`}
              </Text>
              <StackItem size="fill" />
              {!isLast && <Button label="Skip the tour" size="sm" variant="ghost" onClick={close} />}
              {step > 0 && <Button label="Back" size="sm" onClick={() => setStep(step - 1)} />}
              <Button label={isLast ? 'Done' : 'Next'} size="sm" variant="primary" onClick={() => (isLast ? close() : setStep(step + 1))} />
            </HStack>
          </VStack>
        </Card>
      </div>
    </>
  );
}

export function TourSettings() {
  const [, change] = useLaptopSettings();
  return (
    <HStack>
      <Button label="Show the tour" size="sm" onClick={() => change({tour: true})} />
    </HStack>
  );
}
