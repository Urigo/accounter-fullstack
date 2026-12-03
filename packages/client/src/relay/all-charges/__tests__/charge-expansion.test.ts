import { readFileSync } from 'node:fs';
import { parse, print, type DocumentNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  CHARGE_EXPANSION_FILE,
  chargeExpansionSource,
  mirrorChargeExpansion,
} from '../../../../mirror-charge-expansion.js';
import { ChargeExpansionFieldsFragmentDoc } from '../../../gql/graphql.js';
import { chargeExpansionParts } from '../charge-expansion.js';

/** Every GraphQL document in a source file, in a form that ignores how it is laid out. */
function documentsIn(source: string): string[] {
  return [...source.matchAll(/graphql`([^`]*)`/g)].map(match => print(parse(match[1]!)));
}

const fragment = (text: string): DocumentNode => parse(text);

describe('charge-expansion.ts', () => {
  const mirrored = mirrorChargeExpansion(
    ChargeExpansionFieldsFragmentDoc as unknown as DocumentNode,
  );

  // The All Charges screen fetches a charge's details with these fragments and hands them to the
  // section components, which read the fields `ChargeExpansionFields` names. If this fails, a
  // field was added to (or removed from) a section: run
  // `yarn workspace @accounter/client mirror:expansion`, then `yarn generate:relay`.
  it('is the copy of ChargeExpansionFields that the mirror command writes today', () => {
    const committed = readFileSync(CHARGE_EXPANSION_FILE, 'utf8');
    expect(documentsIn(committed)).toEqual(documentsIn(chargeExpansionSource(mirrored)));
  });

  it('lists the same deferred parts, in the same places', () => {
    expect(chargeExpansionParts.map(({ name, parent, path }) => ({ name, parent, path }))).toEqual(
      mirrored.parts.map(({ name, parent, path }) => ({ name, parent, path })),
    );
  });

  it('defers every part, and nothing else', () => {
    // A deferred fragment that is not a part would be read with the fragment around it, which
    // would then wait for it.
    const spreads = [print(mirrored.main), ...mirrored.parts.map(part => print(part.fragment))]
      .join('\n')
      .match(/\.\.\.\w+ @defer/g);
    expect(spreads?.map(spread => spread.slice(3, -7)).sort()).toEqual(
      mirrored.parts.map(part => part.fragmentName).sort(),
    );
  });
});

describe('mirrorChargeExpansion', () => {
  it('puts the fields of a nested fragment where it was spread', () => {
    const { main, parts } = mirrorChargeExpansion(
      fragment(`
        fragment ChargeExpansionFields on Charge { id ...Amount }
        fragment Amount on Charge { totalAmount { raw ...Money } }
        fragment Money on FinancialAmount { currency }
      `),
    );
    expect(parts).toEqual([]);
    expect(print(main)).toBe(
      print(
        fragment(`
          fragment ChargeExpansion_charge on Charge {
            id
            ... on Charge { totalAmount { raw ... on FinancialAmount { currency } } }
          }
        `),
      ),
    );
  });

  it('makes a deferred fragment a part of its own', () => {
    const { main, parts } = mirrorChargeExpansion(
      fragment(`
        fragment ChargeExpansionFields on Charge { id ...Documents @defer }
        fragment Documents on Charge { additionalDocuments { id ...Row } }
        fragment Row on Document { image }
      `),
    );
    expect(print(main)).toContain('...ChargeExpansionDocuments_charge @defer');
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ name: 'Documents', parent: null, path: [] });
    expect(print(parts[0]!.fragment)).toBe(
      print(
        fragment(`
          fragment ChargeExpansionDocuments_charge on Charge {
            additionalDocuments { id ... on Document { image } }
          }
        `),
      ),
    );
  });

  it('moves what is deferred in place into a part on the object it sits on', () => {
    const { parts } = mirrorChargeExpansion(
      fragment(`
        fragment ChargeExpansionFields on Charge { id ...LedgerTable @defer }
        fragment LedgerTable on Charge {
          ledger {
            records { id }
            ... on Ledger @defer {
              validate { ... on LedgerValidation @defer { matches } }
            }
          }
        }
      `),
    );
    expect(parts.map(({ name, parent, path }) => ({ name, parent, path }))).toEqual([
      { name: 'LedgerTable', parent: null, path: [] },
      { name: 'DeferredLedger', parent: 'LedgerTable', path: ['ledger'] },
    ]);
    expect(print(parts[0]!.fragment)).toContain('...ChargeExpansionDeferredLedger_ledger @defer');
    // What is deferred a second time inside it simply arrives with it.
    expect(print(parts[1]!.fragment)).toBe(
      print(
        fragment(`
          fragment ChargeExpansionDeferredLedger_ledger on Ledger {
            validate { ... on LedgerValidation { matches } }
          }
        `),
      ),
    );
  });

  it('uses the response key of an aliased field in a part’s path', () => {
    const { parts } = mirrorChargeExpansion(
      fragment(`
        fragment ChargeExpansionFields on Charge {
          trip: businessTrip { id ... on BusinessTrip @defer { summary { errors } } }
        }
      `),
    );
    expect(parts[0]).toMatchObject({ name: 'DeferredBusinessTrip', parent: null, path: ['trip'] });
  });

  it('marks the rows of a list whose items carry an id that is not their own', () => {
    const { main } = mirrorChargeExpansion(
      fragment(`
        fragment ChargeExpansionFields on Charge {
          ledger {
            records { id }
            validate { differences { id description } }
          }
        }
      `),
    );
    expect(print(main)).toBe(
      print(
        fragment(`
          fragment ChargeExpansion_charge on Charge {
            ledger {
              records { id }
              validate { differences { relayKeyedByPath: __typename id description } }
            }
          }
        `),
      ),
    );
  });

  it('refuses two deferred parts that would share a name', () => {
    expect(() =>
      mirrorChargeExpansion(
        fragment(`
          fragment ChargeExpansionFields on Charge {
            a: ledger { ... on Ledger @defer { balance } }
            b: ledger { ... on Ledger @defer { validate { matches } } }
          }
        `),
      ),
    ).toThrow(/both be named DeferredLedger/);
  });
});
