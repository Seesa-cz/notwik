// Small bounded-concurrency runner for batched storage I/O.

export const IO_CONCURRENCY = 16;

/** Runs `worker` over `items` with at most `limit` concurrent promises. */
export async function forEachLimit<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  if (!items.length) return;
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  });
  await Promise.all(workers);
}
