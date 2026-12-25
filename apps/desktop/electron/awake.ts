// Is an AI working? Its terminal then redraws all the time; one that waits for you stands still.
export class Activity {
  private marks = new Map<string, number[]>(); // the seconds in which each terminal wrote something

  saw(id: string, now: number) {
    if (id === 'preview' || id.startsWith('server:')) return; // a dev server that logs is not an AI at work
    const second = Math.floor(now / 1000);
    const list = this.marks.get(id) ?? [];
    if (list.at(-1) === second) return;
    list.push(second);
    this.marks.set(id, list.filter(s => s > second - 20));
  }
  isBusy(now: number): boolean {
    const from = Math.floor(now / 1000) - 20;
    return [...this.marks.values()].some(l => l.filter(s => s > from).length >= 6);
  }
}
