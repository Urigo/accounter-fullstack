import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isDataModifyingQuery } from '../tenant-db-client.js';

/**
 * The request's database client commits and opens a new transaction after any statement whose text
 * looks like a write: `isDataModifyingQuery` matches words such as `drop`, `update` or `do`, in
 * comments and string literals too. For a read, that is pure cost, extra round trips on every
 * request that runs it (the charges list paid it for a comment that said "drop").
 *
 * This reads every SQL statement in the server's source: the `sql` templates of pgtyped and the
 * templates passed to `.query(`. A statement that looks like a write must be one once its comments
 * and string literals are taken out: an `INSERT INTO`, an `UPDATE … SET`, a `DELETE FROM`, a row
 * lock, DDL, a function or session-setting call that writes.
 */

const SRC = fileURLToPath(new URL('../../../', import.meta.url));

const STATEMENT = /(?:\bsql(?:<[^>]*>)?|\.query(?:<[^>]*>)?\(\s*)`([\s\S]*?)`/g;

/** What the statement does once comments and string literals are taken out. */
function withoutCommentsAndStrings(text: string): string {
  return text
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");
}

const REAL_WRITE =
  /\b(insert\s+into|update\s+[\w."]+(\s+(as\s+)?\w+)?\s+set|delete\s+from|merge\s+into|truncate|create\s|alter\s|drop\s|grant\s|revoke\s|copy\s|for\s+(no\s+key\s+)?update|for\s+(key\s+)?share|set_config|setval|refresh\s+materialized|lock\s+table|call\s+[\w.]+\s*\(|do\s+\$|vacuum|cluster|reindex)/i;

function statements(): { file: string; text: string }[] {
  const found: { file: string; text: string }[] = [];
  for (const file of globSync('**/*.ts', { cwd: SRC })) {
    if (file.includes('__tests__') || file.includes('__generated__') || file.endsWith('.d.ts')) {
      continue;
    }
    const source = readFileSync(SRC + file, 'utf8');
    for (const match of source.matchAll(STATEMENT)) {
      found.push({ file, text: match[1] });
    }
  }
  return found;
}

describe('SQL statements', () => {
  const all = statements();

  it('finds the statements of the server', () => {
    // A guard on the reader itself: if the pattern stopped matching, every check below would pass.
    expect(all.length).toBeGreaterThan(500);
  });

  it('looks like a write only when it writes', () => {
    const misread = all
      .filter(({ text }) => isDataModifyingQuery(text))
      .filter(({ text }) => !REAL_WRITE.test(withoutCommentsAndStrings(text)))
      .map(({ file, text }) => {
        const word = text.match(/\b(\w+)\b/g)?.find(token => isDataModifyingQuery(token));
        return `${file}: "${word}" in ${text.trim().replace(/\s+/g, ' ').slice(0, 80)}…`;
      });
    expect(
      misread,
      'Reword the comment or string, or the column alias, that reads as a write',
    ).toEqual([]);
  });
});
