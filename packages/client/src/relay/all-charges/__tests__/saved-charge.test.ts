import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Kind, parse, type DocumentNode, type SelectionSetNode } from 'graphql';
import { fetchQuery } from 'react-relay';
import {
  createOperationDescriptor,
  Environment,
  getRequest,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
} from 'relay-runtime';
import { describe, expect, it } from 'vitest';
import type { SavedCharge } from '../../../components/charges/charges-table.js';
import { ChargeMutationResultFieldsFragmentDoc } from '../../../gql/graphql.js';
import type { ChargeExpansionQuery } from '../../__generated__/ChargeExpansionQuery.graphql.js';
import { chargeExpansionQuery } from '../charge-expansion.js';
import { writeAccountantApproval, writeSavedCharge } from '../charge-rows.js';

/**
 * A charge that a urql mutation handed back is written into Relay's store, so that the row shows
 * the edit with no request.
 */

type Records = Record<string, Record<string, unknown>>;

function environmentForWrites(): Environment {
  return new Environment({
    // Nothing here fetches.
    network: Network.create(() => Observable.create(() => undefined)),
    // Nothing holds the written data either, so the store must not collect it.
    store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
  });
}

const records = (environment: Environment): Records =>
  environment.getStore().getSource().toJSON() as Records;

/** The charge as `UpdateCharge` hands it back: the fields of a table row. */
function saved(overrides: Record<string, unknown> = {}): SavedCharge {
  return {
    __typename: 'CommonCharge',
    id: 'charge-1',
    accountantApproval: 'UNAPPROVED',
    minEventDate: '2025-01-02',
    minDebitDate: '2025-01-03',
    minDocumentsDate: null,
    maxEventDate: '2025-01-02',
    maxDebitDate: '2025-01-03',
    maxDocumentsDate: null,
    totalAmount: { raw: -117, currency: 'ILS' },
    vat: { raw: -17 },
    counterparty: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Acme' },
    userDescription: 'Office chairs',
    tags: [],
    taxCategory: { id: 'tax-1', name: 'Office expenses' },
    metadata: {
      transactionsCount: 1,
      documentsCount: 0,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
    },
    validationData: { missingInfo: ['TAGS'] },
    ...overrides,
  } as unknown as SavedCharge;
}

describe('writeSavedCharge', () => {
  it('files the charge under its id, with what it links to', () => {
    const environment = environmentForWrites();

    writeSavedCharge(environment, saved());

    const store = records(environment);
    expect(store['charge-1']).toMatchObject({
      __typename: 'CommonCharge',
      userDescription: 'Office chairs',
      accountantApproval: 'UNAPPROVED',
      counterparty: { __ref: 'business-1' },
      taxCategory: { __ref: 'tax-1' },
      tags: { __refs: [] },
    });
    expect(store['business-1']).toMatchObject({ name: 'Acme' });
  });

  it('replaces what the row showed with what the mutation handed back', () => {
    const environment = environmentForWrites();
    writeSavedCharge(environment, saved());

    writeSavedCharge(
      environment,
      saved({
        tags: [{ id: 'tag-1', name: 'Office', namePath: ['Expenses'] }],
        validationData: { missingInfo: [] },
      }),
    );

    const store = records(environment);
    expect(store['charge-1']!.tags).toEqual({ __refs: ['tag-1'] });
    expect(store['tag-1']).toMatchObject({ name: 'Office', namePath: ['Expenses'] });
    const validation = store[(store['charge-1']!.validationData as { __ref: string }).__ref]!;
    expect(validation.missingInfo).toEqual([]);
  });

  it('leaves alone what the mutation did not hand back', () => {
    const environment = environmentForWrites();
    writeSavedCharge(environment, saved());
    // As the list's deferred part would have left it.
    environment.commitUpdate(store => {
      store.get('charge-1')!.setValue('kept', 'aFieldTheMutationDoesNotReturn');
    });

    writeSavedCharge(environment, saved({ userDescription: 'New chairs' }));

    expect(records(environment)['charge-1']).toMatchObject({
      userDescription: 'New chairs',
      aFieldTheMutationDoesNotReturn: 'kept',
    });
  });
});

/**
 * The details under a row are read through `node(id:)`, as "the node, if it is a Charge". Whether
 * a type is a Charge is something the store learns from responses, per type, and a write can
 * unlearn it: the saved charge comes from a urql mutation, which does not carry Relay's marker
 * for it. Then every open details panel of a charge of that type reads as "not a charge".
 */
describe('writeSavedCharge and the details of the charge', () => {
  const variables = { id: 'charge-1' };
  const operation = createOperationDescriptor(getRequest(chargeExpansionQuery), variables);

  /** A store that has fetched the details of charge-1, as an expanded row has. */
  async function environmentWithDetails(): Promise<Environment> {
    const response = {
      // `__isCharge` is the marker: how Relay asks the server whether the node is a Charge.
      data: { node: { __typename: 'CommonCharge', __isCharge: 'CommonCharge', id: 'charge-1' } },
    } as unknown as GraphQLResponse;
    const environment = new Environment({
      network: Network.create(() =>
        Observable.create(sink => {
          sink.next(response);
          sink.complete();
        }),
      ),
      store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
    });
    await new Promise<void>((resolve, reject) => {
      fetchQuery<ChargeExpansionQuery>(environment, chargeExpansionQuery, variables).subscribe({
        complete: resolve,
        error: reject,
      });
    });
    return environment;
  }

  const detailsOf = (environment: Environment) =>
    (environment.lookup(operation.fragment).data as ChargeExpansionQuery['response']).node?.charge;

  it('leaves the open details of the charge readable', async () => {
    const environment = await environmentWithDetails();
    expect(detailsOf(environment)).toBeTruthy();

    writeSavedCharge(environment, saved());

    expect(detailsOf(environment)).toBeTruthy();
  });

  it('leaves the details of other charges of the same type readable', async () => {
    const environment = await environmentWithDetails();

    writeSavedCharge(environment, saved({ id: 'charge-2' }));

    expect(detailsOf(environment)).toBeTruthy();
  });
});

describe('the marker writeSavedCharge adds', () => {
  // The fix above depends on the name Relay's compiler gives that marker. If a Relay upgrade
  // renames it, this fails before the screen does.
  it('is the one the compiled write query looks for', async () => {
    const { default: artifact } = await import('../../__generated__/ChargeRowsWriteQuery.graphql.js');
    const keys = JSON.stringify(artifact).match(/"abstractKey":"[^"]+"/g);
    expect([...new Set(keys)]).toEqual(['"abstractKey":"__isCharge"']);
  });
});

describe('writeAccountantApproval', () => {
  it('sets the status on the charge', () => {
    const environment = environmentForWrites();
    writeSavedCharge(environment, saved());

    writeAccountantApproval(environment, 'charge-1', 'APPROVED');

    expect(records(environment)['charge-1']!.accountantApproval).toBe('APPROVED');
  });

  it('does nothing for a charge the store does not have', () => {
    const environment = environmentForWrites();

    writeAccountantApproval(environment, 'charge-9', 'APPROVED');

    expect(records(environment)['charge-9']).toBeUndefined();
  });
});

/** Every field a selection reads, as a path of response keys, whatever fragment it sits in. */
function fieldPaths(document: DocumentNode, fragmentName: string): Set<string> {
  const fragments = new Map(
    document.definitions.flatMap(definition =>
      definition.kind === Kind.FRAGMENT_DEFINITION ? [[definition.name.value, definition]] : [],
    ),
  );
  const paths = new Set<string>();
  const walk = (selectionSet: SelectionSetNode, prefix: string): void => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        const key = `${prefix}${selection.alias?.value ?? selection.name.value}`;
        if (selection.selectionSet) {
          walk(selection.selectionSet, `${key}.`);
        } else {
          paths.add(key);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet, prefix);
      } else {
        walk(fragments.get(selection.name.value)!.selectionSet, prefix);
      }
    }
  };
  walk(fragments.get(fragmentName)!.selectionSet, '');
  return paths;
}

describe('the discussion counter of a row', () => {
  const counter = { total: 2, open: 1 };

  /** The counter as the list's deferred part files it. */
  function environmentWithCounter(): Environment {
    const environment = environmentForWrites();
    writeSavedCharge(environment, saved());
    environment.commitUpdate(store => {
      const summary = store.create('client:charge-1:discussionSummary', 'DiscussionSummary');
      summary.setValue(counter.total, 'total');
      summary.setValue(counter.open, 'open');
      store.get('charge-1')!.setLinkedRecord(summary, 'discussionSummary');
    });
    return environment;
  }

  // The counter is read apart from the row (`ChargeRowsDiscussions_charge`, deferred), and a
  // charge mutation does not return it: an edit of the row must not wipe it from the store.
  it('is left in the store by an edit of the row', () => {
    const environment = environmentWithCounter();

    writeSavedCharge(environment, saved({ userDescription: 'New chairs' }));

    const store = records(environment);
    expect(store['charge-1']).toMatchObject({
      userDescription: 'New chairs',
      discussionSummary: { __ref: 'client:charge-1:discussionSummary' },
    });
    expect(store['client:charge-1:discussionSummary']).toMatchObject(counter);
  });

  it('is not read by the row fragment, which the mutation result has to cover', () => {
    const source = readFileSync(path.join(import.meta.dirname, '../charge-rows.ts'), 'utf8');
    const row = [...source.matchAll(/graphql`([^`]*)`/g)]
      .map(match => match[1]!)
      .find(text => text.includes('fragment ChargeRows_charges'))!;
    expect(row).not.toContain('discussionSummary');
  });
});

describe('the row fragment and the mutation result', () => {
  // `writeSavedCharge` files a mutation's result as the row. A field the row reads that the
  // mutation does not return would be written as missing. If this fails, a field was added to
  // `ChargeRows_charges` (relay/all-charges/charge-rows.ts) but not to a cell's fragment under
  // components/charges/cells, which is what `ChargeMutationResultFields` is made of.
  it('has the mutation return every field the row reads', () => {
    const source = readFileSync(path.join(import.meta.dirname, '../charge-rows.ts'), 'utf8');
    const rowFragment = [...source.matchAll(/graphql`([^`]*)`/g)]
      .map(match => match[1]!)
      .find(text => text.includes('fragment ChargeRows_charges'))!;

    const read = fieldPaths(parse(rowFragment), 'ChargeRows_charges');
    const returned = fieldPaths(
      ChargeMutationResultFieldsFragmentDoc as unknown as DocumentNode,
      'ChargeMutationResultFields',
    );

    expect(read.size).toBeGreaterThan(20);
    expect([...read].filter(field => !returned.has(field))).toEqual([]);
  });
});
