import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isDataModifyingQuery } from '../../../app-providers/tenant-db-client.js';

/**
 * The request's database client commits and opens a new transaction after any statement whose text
 * looks like a write (`isDataModifyingQuery` matches words such as `drop` or `update`, comments
 * included). For a read that is pure cost: extra round trips on every request that runs it. The
 * charges list runs on every page that shows charges, so its statements must not look like writes.
 */
const READ_STATEMENTS = ['getChargesByFilters', 'getChargesByIds', 'getSimilarCharges'];

function statementText(source: string, name: string): string | null {
  const match = source.match(new RegExp(`const ${name} = sql<[^>]+>\`([\\s\\S]*?)\`;`));
  return match ? match[1] : null;
}

describe('charges provider read statements', () => {
  const source = readFileSync(new URL('../charges.provider.ts', import.meta.url), 'utf8');

  it.each(READ_STATEMENTS)('%s is not mistaken for a write', name => {
    const text = statementText(source, name);
    expect(text, `${name} not found in charges.provider.ts`).not.toBeNull();
    expect(isDataModifyingQuery(text!)).toBe(false);
  });
});
