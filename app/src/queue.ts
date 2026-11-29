// All file operations run one after another, so watcher events are handled only after the app's own
// operation has updated the session (D16). One queue per window; every storage access goes through it.
export class Queue {
  private chain: Promise<unknown> = Promise.resolve();

  /** `report` shows a failure of a task; `after` runs after every task, failed or not. */
  constructor(private readonly report: (e: unknown) => void, private readonly after: () => void) {}

  run = <T>(task: () => Promise<T>): Promise<T | undefined> => {
    const next = this.chain.then(async () => {
      try {
        return await task();
      } catch (e) {
        this.report(e);
        return undefined;
      } finally {
        this.after();
      }
    });
    this.chain = next;
    return next;
  };
}
