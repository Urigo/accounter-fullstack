import { fetchQuery } from 'react-relay';
import {
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
} from 'relay-runtime';
import { describe, expect, it } from 'vitest';
import type { ChargeExpansionQuery } from '../__generated__/ChargeExpansionQuery.graphql.js';
import { chargeExpansionQuery } from '../all-charges/charge-expansion.js';
import { getDataID, PATH_KEYED_ALIAS } from '../path-keyed.js';

const NEW_RECORD_ID = '00000000-0000-0000-0000-000000000000';

describe('getDataID', () => {
  it('files an object under its id', () => {
    expect(getDataID({ __typename: 'LedgerRecord', id: 'record-1' })).toBe('record-1');
  });

  it('files an object that carries the alias by its place instead', () => {
    expect(
      getDataID({ [PATH_KEYED_ALIAS]: 'LedgerRecord', __typename: 'LedgerRecord', id: 'record-1' }),
    ).toBeUndefined();
  });

  it('leaves an object with no id to Relay', () => {
    expect(getDataID({ __typename: 'Ledger' })).toBeUndefined();
  });
});

/**
 * The case the alias exists for, through Relay's own store: a charge's stored ledger records, and
 * the "differences" the server proposes for them, which reuse the stored records' ids.
 */
describe('a charge’s ledger differences in the store', () => {
  const record = (id: string, description: string) => ({
    __typename: 'LedgerRecord',
    id,
    description,
  });
  const difference = (id: string, description: string) => ({
    [PATH_KEYED_ALIAS]: 'LedgerRecord',
    ...record(id, description),
  });

  // What the server sends for `ChargeExpansionQuery`: the charge, then two deferred parts.
  const responses: GraphQLResponse[] = [
    // `__isCharge` is how Relay asks whether the node is a Charge, the type the fragments are on.
    { data: { node: { __typename: 'CommonCharge', __isCharge: 'CommonCharge', id: 'charge-1' } } },
    {
      data: {
        id: 'charge-1',
        ledger: { __typename: 'Ledger', records: [record('record-1', 'stored')] },
      },
      path: ['node'],
      label:
        'ChargeExpansion_charge$defer$ChargeExpansionChargeLedgerRecordsTableFields_charge',
    },
    {
      data: {
        validate: {
          __typename: 'LedgerValidation',
          matches: [],
          differences: [
            difference('record-1', 'proposed'),
            difference(NEW_RECORD_ID, 'new A'),
            difference(NEW_RECORD_ID, 'new B'),
          ],
        },
      },
      path: ['node', 'ledger'],
      label:
        'ChargeExpansionChargeLedgerRecordsTableFields_charge$defer$ChargeExpansionDeferredLedger_ledger',
      extensions: { is_final: true },
    },
  ] as unknown as GraphQLResponse[];

  async function storeAfterFetch(withAlias: boolean) {
    const environment = new Environment({
      network: Network.create(() =>
        Observable.create(sink => {
          for (const response of responses) {
            sink.next(response);
          }
          sink.complete();
        }),
      ),
      // Nothing holds the query here, so the store must not collect it before the test reads it.
      store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
      ...(withAlias ? { getDataID: value => getDataID(value) as string } : {}),
    });
    // To the end of the response: a promise of the query would settle on its first part.
    await new Promise<void>((resolve, reject) => {
      fetchQuery<ChargeExpansionQuery>(environment, chargeExpansionQuery, {
        id: 'charge-1',
      }).subscribe({ complete: resolve, error: reject });
    });
    return environment.getStore().getSource().toJSON() as Record<string, Record<string, unknown>>;
  }

  const descriptions = (records: Record<string, Record<string, unknown>>) =>
    Object.values(records)
      .filter(entry => entry.__typename === 'LedgerRecord')
      .map(entry => entry.description)
      .sort();

  it('keeps each difference apart from the stored record whose id it carries', async () => {
    const records = await storeAfterFetch(true);

    expect(records['record-1']?.description).toBe('stored');
    expect(descriptions(records)).toEqual(['new A', 'new B', 'proposed', 'stored']);
  });

  it('would lose three of the four rows if they were filed by id', async () => {
    // What Relay does unaided, to show the test above tests something.
    const records = await storeAfterFetch(false);

    expect(records['record-1']?.description).toBe('proposed');
    expect(descriptions(records)).toEqual(['new B', 'proposed']);
  });
});
