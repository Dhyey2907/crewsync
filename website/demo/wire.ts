/** One thing the pretend laptop tells the app about. */
export function signal<A extends unknown[]>() {
  const listeners = new Set<(...args: A) => void>();
  return {
    on: (cb: (...args: A) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    emit: (...args: A) => {
      for (const l of [...listeners]) l(...args);
    },
  };
}

export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** What everything says that would need a real laptop, a real AI or the internet. */
export const NOT_HERE = 'This needs the real app. Nothing is connected in this preview.';
