/**
 * Re-drive a captured `.eml` through the gateway webhook, signed exactly as the Cloudflare Worker
 * signs it. See `src/replay-eml.ts` for the implementation and
 * `yarn workspace @accounter/email-ingestion-gateway replay:eml --help`-style usage below:
 *
 *   yarn workspace @accounter/email-ingestion-gateway replay:eml path/to/message.eml \
 *     [--recipient alias@example.com] [--received-at 2026-10-01T12:00:00Z] [--dry-run]
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as dotenv } from 'dotenv';
import { runReplayCli } from '../src/replay-eml.js';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Load the package `.env` like the gateway service does, quiet when absent.
dotenv({
  path:
    process.env.TEST_ENV_FILE && process.env.TEST_ENV_FILE.trim() !== ''
      ? process.env.TEST_ENV_FILE
      : resolve(packageRoot, '.env'),
  quiet: process.env.DOTENV_DEBUG !== '1',
  debug: process.env.DOTENV_DEBUG === '1',
});

runReplayCli(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
