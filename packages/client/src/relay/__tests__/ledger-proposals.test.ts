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

/**
 * Relay keeps one record per `id`. What generating a charge's ledger again would write used to
 * come as ledger records carrying the ids of the stored records they would replace, which the
 * store would have merged into those. They now come as `ProposedLedgerRecord`, which has no id.
 * This runs a response with both through Relay's own store.
 */
describe('a charge’s proposed ledger records in the store', () => {
  // What the server sends for `ChargeExpansionQuery`: the charge, then two deferred parts.
  const responses = [
    // `__isCharge` is how Relay asks whether the node is a Charge, the type the fragments are on.
    {
      data: { node: { __typename: 'CommonCharge', __isCharge: 'CommonCharge', id: 'charge-1' } },
    },
    {
      data: {
        id: 'charge-1',
        ledger: {
          __typename: 'Ledger',
          records: [{ __typename: 'LedgerRecord', id: 'record-1', description: 'stored' }],
        },
      },
      path: ['node'],
      label: 'ChargeExpansion_charge$defer$ChargeExpansionChargeLedgerRecordsTableFields_charge',
    },
    {
      data: {
        validate: {
          __typename: 'LedgerValidation',
          matches: [],
          proposedRecords: [
            { replacesRecordId: 'record-1', description: 'proposed' },
            { replacesRecordId: null, description: 'new A' },
            { replacesRecordId: null, description: 'new B' },
          ],
        },
      },
      path: ['node', 'ledger'],
      label:
        'ChargeExpansionChargeLedgerRecordsTableFields_charge$defer$ChargeExpansionDeferredLedger_ledger',
      extensions: { is_final: true },
    },
  ] as unknown as GraphQLResponse[];

  it('keeps each proposal apart from the stored record it would replace', async () => {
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
    });
    // To the end of the response: a promise of the query would settle on its first part.
    await new Promise<void>((resolve, reject) => {
      fetchQuery<ChargeExpansionQuery>(environment, chargeExpansionQuery, {
        id: 'charge-1',
      }).subscribe({ complete: resolve, error: reject });
    });

    const records = environment.getStore().getSource().toJSON() as Record<
      string,
      Record<string, unknown>
    >;
    expect(records['record-1']).toMatchObject({ __typename: 'LedgerRecord', description: 'stored' });
    const proposals = Object.values(records).filter(
      entry => entry.__typename === 'ProposedLedgerRecord',
    );
    expect(proposals.map(entry => entry.description).sort()).toEqual([
      'new A',
      'new B',
      'proposed',
    ]);
    expect(proposals.find(entry => entry.description === 'proposed')).toMatchObject({
      replacesRecordId: 'record-1',
    });
  });
});
