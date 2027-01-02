import { moveFiles } from '../files/move-files.js';
import { CloudinaryProvider } from '../modules/app-providers/cloudinary.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { getLogger, LOG_SCOPES, serializeError } from '../observability/log.js';
import type { Environment } from '../shared/types/index.js';
import { scheduleEvery } from './utils.js';

const { log } = getLogger(import.meta.url, { module: LOG_SCOPES.jobs });

/** When something did not work or has come since, or another server was at it and may have stopped. */
const TRY_AGAIN_MS = 60 * 60_000;

/**
 * Moves the files of `MOVE_FILES_FROM_CLOUDINARY` in the background, from now on and until all that
 * can be moved is moved. The log says how it went. `cancel` ends it between two files.
 */
export function startMovingFiles(
  env: Environment,
  businesses: 'all' | readonly string[],
  db: DBProvider,
): { cancel: () => void } {
  const ended = new AbortController();
  const cloudinary = new CloudinaryProvider(env);
  const failedBefore = new Set<string>();

  async function run(): Promise<void> {
    try {
      const options = { signal: ended.signal, failedBefore };
      const move = await moveFiles(env, db, cloudinary, businesses, options);
      if (!move || ended.signal.aborted) {
        return;
      }
      log(move.finished ? 'info' : 'error', 'files-moved', move);
      // A file can have come since the run began. The next run takes it.
      if (move.finished && move.failed === 0 && move.left <= move.missing) {
        schedule.cancel();
      }
    } catch (error) {
      if (!ended.signal.aborted) {
        log('error', 'files-move-failed', { error: serializeError(error) });
      }
    }
  }

  const schedule = scheduleEvery(TRY_AGAIN_MS, run);
  void run();
  return {
    cancel: () => {
      ended.abort();
      schedule.cancel();
    },
  };
}
