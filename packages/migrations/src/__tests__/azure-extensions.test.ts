import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Extensions the migrations may create.
 *
 * Staging and production run on Azure Database for PostgreSQL, which refuses `CREATE EXTENSION`
 * for anything not listed in the server's `azure.extensions` parameter, and the deploy fails at
 * `yarn db:migrate` (as `btree_gist` did in `2026-12-07T12-00-00.tax-incentive-regimes`). A local
 * Postgres accepts any contrib extension, so nothing short of a deploy would otherwise catch it.
 *
 * Add an extension here only after it has been added to `azure.extensions` on both the staging and
 * the production server.
 */
const AZURE_ALLOWED_EXTENSIONS = new Set(['pg_trgm']);

const ACTIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'actions');

const CREATE_EXTENSION = /create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?/gi;

function extensionsCreatedBy(source: string): string[] {
  return [...source.matchAll(CREATE_EXTENSION)].map(match => match[1].toLowerCase());
}

describe('migration extensions', () => {
  it('parses CREATE EXTENSION statements', () => {
    expect(
      extensionsCreatedBy(
        'CREATE EXTENSION IF NOT EXISTS pg_trgm;\ncreate extension "btree_gist" with schema public;',
      ),
    ).toEqual(['pg_trgm', 'btree_gist']);
  });

  it('creates only extensions allow-listed on the Azure servers', () => {
    const offending = readdirSync(ACTIONS_DIR)
      .filter(file => file.endsWith('.ts'))
      .flatMap(file =>
        extensionsCreatedBy(readFileSync(join(ACTIONS_DIR, file), 'utf8'))
          .filter(extension => !AZURE_ALLOWED_EXTENSIONS.has(extension))
          .map(extension => `${file}: ${extension}`),
      );

    expect(
      offending,
      'These extensions are not in azure.extensions on staging/production, so the deploy would fail. ' +
        'Avoid the extension, or add it to azure.extensions on both servers first and then to ' +
        'AZURE_ALLOWED_EXTENSIONS.',
    ).toEqual([]);
  });
});
