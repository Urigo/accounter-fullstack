// Load `.env` files with Node's own parser (`util.parseEnv`), in place of the `dotenv` package.
//
// One file, four places: `packages/migrations/src/env-files.ts`, and identical copies in the
// server, the MCP server and the email gateway, whose builds cannot import across packages.
// `packages/migrations/src/__tests__/env-files.test.ts` fails if a copy drifts.
// Deliberately dependency-free: tests and scripts across the repo import it, like
// `local-db-guard.ts` beside it.

import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

/**
 * The variable names dotenv accepts. `util.parseEnv` takes whatever stands before the first `=`,
 * so without this a comment written as `; set ALLOW_REMOTE_DB=1 …` (the repo's templates use `;`)
 * would become a variable named `; set ALLOW_REMOTE_DB`.
 */
const VARIABLE_NAME = /^[\w.-]+$/;

/**
 * Read env files in order and copy what they define into `target` (default `process.env`), as
 * dotenv's `config({ path })` did:
 *
 * - a file that does not exist is skipped;
 * - a variable `target` already has, even as an empty string, is left alone;
 * - when files define the same variable, the earlier file wins.
 *
 * Unlike dotenv, a `NAME: value` line (YAML-style) is not read: Node's parser knows only `=`.
 *
 * Returns every variable the files define, including those that were not copied because `target`
 * already had them: dotenv's `parsed`. The guards read it to refuse a per-command opt-in written
 * into a file.
 */
export function loadEnvFiles(
  paths: string | readonly string[],
  target: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const path of typeof paths === 'string' ? [paths] : paths) {
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    // A byte-order mark would otherwise become part of the first variable's name.
    for (const [name, value] of Object.entries(parseEnv(text.replace(/^\uFEFF/, '')))) {
      if (value !== undefined && VARIABLE_NAME.test(name) && parsed[name] === undefined) {
        parsed[name] = value;
      }
    }
  }
  for (const [name, value] of Object.entries(parsed)) {
    if (target[name] === undefined) {
      target[name] = value;
    }
  }
  return parsed;
}
