/**
 * Runs at most `concurrency` of the given tasks at a time, in the order they were queued. A task's
 * failure is its own: it releases its slot and the next task starts.
 */
export function createConcurrencyLimit(concurrency: number) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error(`Concurrency must be a positive integer, got ${concurrency}`);
  }
  let active = 0;
  const queue: Array<() => void> = [];

  // A finished task hands its slot straight to the next queued one, so a task queued later cannot
  // take the slot in between.
  const next = () => {
    const waiting = queue.shift();
    if (waiting) {
      waiting();
    } else {
      active -= 1;
    }
  };

  return async function limit<T>(task: () => Promise<T>): Promise<T> {
    if (active >= concurrency) {
      await new Promise<void>(resolve => queue.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await task();
    } finally {
      next();
    }
  };
}

/** The same for the tasks of each key by itself: for those of each business, say. */
export function createConcurrencyLimitByKey(concurrency: number) {
  const queues = new Map<
    string,
    { limit: ReturnType<typeof createConcurrencyLimit>; tasks: number }
  >();

  return async function limitByKey<T>(key: string, task: () => Promise<T>): Promise<T> {
    const queue = queues.get(key) ?? { limit: createConcurrencyLimit(concurrency), tasks: 0 };
    queues.set(key, queue);
    queue.tasks += 1;
    try {
      return await queue.limit(task);
    } finally {
      queue.tasks -= 1;
      if (queue.tasks === 0) {
        queues.delete(key);
      }
    }
  };
}
