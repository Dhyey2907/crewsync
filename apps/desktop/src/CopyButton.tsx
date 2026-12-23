// Copies a prompt, a task or a handoff, and says so for a moment.
import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';

export default function CopyButton({text, label = 'Copy'}: {text: string; label?: string}) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(t);
  }, [done]);
  return <Button label={done ? 'Copied' : label} size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true))} />;
}
