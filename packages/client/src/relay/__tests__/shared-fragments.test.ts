import { readFileSync } from 'node:fs';
import { parse, print } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  mirrorFragment,
  mirrorSharedFragments,
  SHARED_FRAGMENTS_FILE,
  sharedFragmentsSource,
} from '../../../mirror-shared-fragments.js';
import * as documents from '../../gql/graphql.js';

/** Every GraphQL document in a source file, in a form that ignores how it is laid out. */
function documentsIn(source: string): string[] {
  return [...source.matchAll(/graphql`([^`]*)`/g)].map(match => print(parse(match[1]!)));
}

describe('relay/shared-fragments', () => {
  // Relay screens hand these fields to components urql screens use too. If this fails, a field was
  // added to (or removed from) one of those urql fragments: run
  // `yarn workspace @accounter/client mirror:fragments`, then `yarn generate:relay`.
  it('holds the copies the mirror command writes today', () => {
    const committed = readFileSync(SHARED_FRAGMENTS_FILE, 'utf8');
    const expected = sharedFragmentsSource(
      mirrorSharedFragments(documents as unknown as Record<string, unknown>),
    );
    expect(documentsIn(committed)).toEqual(documentsIn(expected));
  });

  it('inlines fragment spreads, drops @defer and @stream, and renames the fragment for Relay', () => {
    const document = parse(/* GraphQL */ `
      fragment Example on FinancialEntity {
        id
        ...Named @defer
      }
      fragment Named on FinancialEntity {
        name
      }
    `);
    expect(print(mirrorFragment(document, 'Example'))).toBe(
      print(
        parse(/* GraphQL */ `
          fragment sharedFragments_Example on FinancialEntity {
            id
            ... on FinancialEntity {
              name
            }
          }
        `),
      ),
    );
  });
});
