import { readFileSync } from 'node:fs';
import pg from 'pg';
import { vi } from 'vitest';

// Counting the SQL statements a request sends, for the statement-budget tests. Each statement is a
// round trip to the database, so a count that grows with the rows is a per-row query.

const RELAY_ARTIFACTS = new URL('../../../../client/src/relay/__generated__/', import.meta.url);

/**
 * The text of one of the client's Relay queries, as its compiled artifact holds it. `@defer` is
 * taken out, so the whole response arrives at once; the deferred fields are still resolved and
 * counted.
 */
export function clientQuery(name: string): string {
  const source = readFileSync(new URL(`${name}.graphql.ts`, RELAY_ARTIFACTS), 'utf8');
  const match = source.match(/"text": ("(?:[^"\\]|\\.)*")/);
  if (!match) {
    throw new Error(`No query text in ${name}.graphql.ts; run yarn generate`);
  }
  const text = JSON.parse(match[1]) as string;
  return text.replace(/@defer(\([^)]*\))?/g, '');
}

/** The statements sent on any connection while `run` is in flight, each as its first words. */
export async function recordStatements(run: () => Promise<void>): Promise<string[]> {
  const query = pg.Client.prototype.query;
  const statements: string[] = [];
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (
    this: pg.Client,
    ...args: unknown[]
  ) {
    const [first] = args;
    const text = typeof first === 'string' ? first : (first as { text?: string } | null)?.text;
    statements.push((text ?? '?').replace(/\s+/g, ' ').trim().slice(0, 100));
    return (query as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof query);
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return statements;
}

/**
 * The statements of the run that sent the fewest, out of at least three. How DataLoader splits a
 * request's reads into batches depends on when each resolver runs, so the same request can send a
 * few statements more on one run than on the next. The fewest is what the code needs.
 *
 * On a busy machine three runs in a row can each send one too many, so while the fewest is above
 * `limit`, the most the test accepts, it tries again, up to ten runs. A statement the code really
 * added is sent on every run, so it still fails.
 */
export async function fewestStatements(
  run: () => Promise<unknown>,
  limit: number,
): Promise<string[]> {
  let fewest: string[] | undefined;
  for (let i = 0; i < 3 || (i < 10 && fewest!.length > limit); i++) {
    const statements = await recordStatements(async () => {
      await run();
    });
    if (!fewest || statements.length < fewest.length) {
      fewest = statements;
    }
  }
  return fewest!;
}

/** The statements one list has more of than the other, for a failure message. */
export function extra(list: string[], than: string[]): string[] {
  const left = [...than];
  return list.filter(statement => {
    const at = left.indexOf(statement);
    if (at === -1) {
      return true;
    }
    left.splice(at, 1);
    return false;
  });
}

