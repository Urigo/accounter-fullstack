import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse, print, type DocumentNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  MIRRORED_DIR,
  MIRRORED_QUERIES,
  mirroredFileName,
  mirroredSource,
  mirrorQuery,
} from '../../../mirror-relay-documents.js';
import * as documents from '../../gql/graphql.js';

/** Every GraphQL document in a source file, in a form that ignores how it is laid out. */
function documentsIn(source: string): string[] {
  return [...source.matchAll(/graphql`([^`]*)`/g)].map(match => print(parse(match[1]!)));
}

const documentOf = (operation: string): DocumentNode =>
  (documents as unknown as Record<string, DocumentNode>)[`${operation}Document`]!;

describe('relay/mirrored', () => {
  // A screen fetches these through Relay and hands the data to components that read the fields the
  // urql query names. If this fails, a field was added to (or removed from) that query or one of
  // its fragments: run `yarn workspace @accounter/client mirror:relay`, then `yarn generate:relay`.
  it.each(MIRRORED_QUERIES)('holds the copy of %s that the mirror command writes today', operation => {
    const committed = readFileSync(path.join(MIRRORED_DIR, mirroredFileName(operation)), 'utf8');
    const expected = mirroredSource(operation, mirrorQuery(documentOf(operation), operation));
    expect(documentsIn(committed)).toEqual(documentsIn(expected));
  });

  it('inlines fragment spreads, drops @defer and @stream, and renames the query for Relay', () => {
    const document = parse(/* GraphQL */ `
      query Example($id: UUID!) {
        financialEntity(id: $id) {
          id
          ...Named @defer
          ... on Business @defer {
            name
          }
        }
      }
      fragment Named on FinancialEntity {
        name
        ...Owner
      }
      fragment Owner on FinancialEntity {
        ownerId
      }
    `);
    expect(print(mirrorQuery(document, 'Example'))).toBe(
      print(
        parse(/* GraphQL */ `
          query ExampleQuery($id: UUID!) {
            financialEntity(id: $id) {
              id
              ... on FinancialEntity {
                name
                ... on FinancialEntity {
                  ownerId
                }
              }
              ... on Business {
                name
              }
            }
          }
        `),
      ),
    );
  });

  it('refuses a query the document does not define', () => {
    expect(() => mirrorQuery(parse('query Other { __typename }'), 'Example')).toThrow(
      'does not define the query Example',
    );
  });
});
