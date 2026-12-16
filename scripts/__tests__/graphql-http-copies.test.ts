/**
 * The email-ingestion gateway and the scraper app each call the Accounter server through a copy of
 * the same small GraphQL client. They are copies because neither package imports the other; this
 * keeps them the same, and checks the operation name each sends for every document they hold.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOperationAST, parse } from 'graphql';
import { describe, expect, it } from 'vitest';
import * as gatewayDocuments from '../../packages/email-ingestion-gateway/src/graphql/mutations.js';
import { operationNameOf } from '../../packages/email-ingestion-gateway/src/graphql/http.js';
import * as scraperDocuments from '../../packages/scraper-app/src/server/graphql/mutations.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COPIES = [
  'packages/email-ingestion-gateway/src/graphql/http.ts',
  'packages/scraper-app/src/server/graphql/http.ts',
];

/** The exported GraphQL documents of a module: its string exports that parse as one. */
function documentsOf(module: Record<string, unknown>): [string, string][] {
  return Object.entries(module).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === 'string' && /\b(query|mutation|subscription)\b/.test(entry[1]),
  );
}

describe('the GraphQL client copies', () => {
  it('are identical', () => {
    const [first, ...rest] = COPIES.map(file => readFileSync(path.join(root, file), 'utf8'));
    for (const copy of rest) expect(copy).toBe(first);
  });

  it.each([
    ['email-ingestion-gateway', gatewayDocuments],
    ['scraper-app', scraperDocuments],
  ])('send the operation name graphql-js reads in every %s document', (_pkg, module) => {
    const documents = documentsOf(module as Record<string, unknown>);
    expect(documents.length).toBeGreaterThan(0);
    for (const [name, document] of documents) {
      const expected = getOperationAST(parse(document))?.name?.value;
      expect({ name, operationName: operationNameOf(document) }).toEqual({
        name,
        operationName: expected,
      });
    }
  });
});
