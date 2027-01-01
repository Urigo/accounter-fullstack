import { writeSync } from 'node:fs';
import { workerData } from 'node:worker_threads';

// Ends the drawing process when it takes too much memory, or when the service that started it is gone.
// It is a thread of its own, because one calculation can keep the main thread busy for a long time.

const MEMORY_LIMIT = 1024 * 2 ** 20;

setInterval(() => {
  const tooLarge = process.memoryUsage.rss() > MEMORY_LIMIT;
  if (!tooLarge && process.ppid === workerData) return;
  try {
    if (tooLarge) writeSync(3, '{"error":"TOO_LARGE"}\n');
  } finally {
    process.kill(process.pid, 'SIGKILL');
  }
}, 50);
