import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fetchQuery } from 'react-relay';
import {
  createOperationDescriptor,
  getRequest,
  type Environment,
  type GraphQLTaggedNode,
} from 'relay-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import chargeExpansionArtifact from '../__generated__/ChargeExpansionQuery.graphql.js';
import approvalMutation, {
  type UseUpdateChargeAccountantApprovalMutation,
} from '../__generated__/UseUpdateChargeAccountantApprovalMutation.graphql.js';
import updateChargeMutation, {
  type UseUpdateChargeMutation,
} from '../__generated__/UseUpdateChargeMutation.graphql.js';
import { createTestEnvironment, type TestPayload } from '../testing-environment.js';
import { mutate, toSentVariables, type MutationNode } from '../use-mutation.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
}));

type Records = Record<string, Record<string, unknown>>;

const updateCharge: MutationNode<UseUpdateChargeMutation> = updateChargeMutation;
const updateApproval: MutationNode<UseUpdateChargeAccountantApprovalMutation> = approvalMutation;
const chargeExpansionQuery: GraphQLTaggedNode = chargeExpansionArtifact;

const sent: { name: string; variables: unknown; metadata: unknown }[] = [];
let answer: () => TestPayload;
let environment: Environment;

beforeEach(() => {
  sent.length = 0;
  environment = createTestEnvironment((name, variables, cacheConfig) => {
    sent.push({ name, variables, metadata: cacheConfig.metadata });
    return answer();
  });
  // Nothing on screen holds what the tests write, so the store must not collect it.
  environment.getStore().holdGC();
  current.environment = environment;
});

const records = (): Records => environment.getStore().getSource().toJSON() as unknown as Records;

/** The charge as `updateCharge` hands it back: the fields of its row. */
const saved = (overrides: Record<string, unknown> = {}): TestPayload => ({
  data: {
    updateCharge: {
      __typename: 'UpdateChargeSuccessfulResult',
      charge: {
        __typename: 'CommonCharge',
        // How Relay asks the server whether the object is a Charge.
        __isCharge: 'CommonCharge',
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
      },
    },
  },
});

const save = (overrides?: Record<string, unknown>) => {
  answer = () => saved(overrides);
  return mutate(updateCharge, { chargeId: 'charge-1', fields: {} });
};

describe('a charge that a mutation hands back', () => {
  it('is in the store, with what it links to, by the time the call resolves', async () => {
    const result = await save();

    expect(result.error).toBeUndefined();
    expect(result.data?.updateCharge).toMatchObject({ charge: { id: 'charge-1' } });
    expect(records()['charge-1']).toMatchObject({
      __typename: 'CommonCharge',
      userDescription: 'Office chairs',
      accountantApproval: 'UNAPPROVED',
      counterparty: { __ref: 'business-1' },
      tags: { __refs: [] },
    });
    expect(records()['business-1']).toMatchObject({ name: 'Acme' });
  });

  it('replaces what its row showed', async () => {
    await save();
    await save({
      tags: [{ id: 'tag-1', name: 'Office', namePath: ['Expenses'] }],
      validationData: { missingInfo: [] },
    });

    const charge = records()['charge-1']!;
    expect(charge.tags).toEqual({ __refs: ['Tag:tag-1'] });
    expect(records()['Tag:tag-1']).toMatchObject({ name: 'Office', namePath: ['Expenses'] });
    const validation = records()[(charge.validationData as { __ref: string }).__ref]!;
    expect(validation.missingInfo).toEqual([]);
  });

  // The counter is read apart from the row (`ChargeRowsDiscussions_charge`, deferred), and a charge
  // mutation does not return it: an edit of the row must not wipe it from the store.
  it('leaves the discussion counter of the row alone', async () => {
    await save();
    environment.commitUpdate(store => {
      const summary = store.create('client:charge-1:discussionSummary', 'DiscussionSummary');
      summary.setValue(2, 'total');
      store.get('charge-1')!.setLinkedRecord(summary, 'discussionSummary');
    });

    await save({ userDescription: 'New chairs' });

    expect(records()['charge-1']).toMatchObject({
      userDescription: 'New chairs',
      discussionSummary: { __ref: 'client:charge-1:discussionSummary' },
    });
  });

  it('is not asked for its discussion counter', () => {
    const source = readFileSync(
      path.join(import.meta.dirname, '../all-charges/charge-rows.ts'),
      'utf8',
    );
    const row = [...source.matchAll(/graphql`([^`]*)`/g)]
      .map(match => match[1]!)
      .find(text => text.includes('fragment ChargeRows_charges'))!;
    expect(row).not.toContain('discussionSummary');
  });

  // The details under a row are read as "the node, if it is a Charge", which the store learns from
  // answers, per type. A payload without Relay's marker for it would unlearn it.
  it('leaves the open details of charges of its type readable', async () => {
    answer = () => ({
      data: { node: { __typename: 'CommonCharge', __isCharge: 'CommonCharge', id: 'charge-1' } },
    });
    const variables = { id: 'charge-1' };
    await new Promise<void>((resolve, reject) => {
      fetchQuery(environment, chargeExpansionQuery, variables).subscribe({
        complete: () => resolve(),
        error: reject,
      });
    });
    const details = () => {
      const operation = createOperationDescriptor(getRequest(chargeExpansionQuery), variables);
      return (environment.lookup(operation.fragment).data as { node?: { charge?: unknown } }).node
        ?.charge;
    };
    expect(details()).toBeTruthy();

    await save();
    await save({ id: 'charge-2' });

    expect(details()).toBeTruthy();
  });
});

describe('mutate', () => {
  it('runs the updater with what the payload does not file by itself', async () => {
    await save();
    answer = () => ({ data: { updateChargeAccountantApproval: 'APPROVED' } });

    await mutate(
      updateApproval,
      { chargeId: 'charge-1', status: 'APPROVED' },
      {
        updater: (store, data) =>
          store
            .get('charge-1')
            ?.setValue(data?.updateChargeAccountantApproval, 'accountantApproval'),
      },
    );

    expect(records()['charge-1']!.accountantApproval).toBe('APPROVED');
  });

  it('resolves with the errors of an answer that has no data, extensions included', async () => {
    const error = { message: 'Refused', extensions: { code: 'LOCKED', reopenTo: '2025-01-01' } };
    answer = () => ({ data: null, errors: [error] });

    const result = await mutate(updateCharge, { chargeId: 'charge-1', fields: {} });

    expect(result.data).toBeUndefined();
    expect(result.error).toMatchObject({ message: 'Refused', graphQLErrors: [error] });
    expect(result.error?.networkError).toBeUndefined();
  });

  it('resolves with a network error when the server cannot be reached', async () => {
    const failure = new TypeError('Failed to fetch');
    answer = () => {
      throw failure;
    };

    const result = await mutate(updateCharge, { chargeId: 'charge-1', fields: {} });

    expect(result).toEqual({
      error: { message: 'Failed to fetch', graphQLErrors: [], networkError: failure },
    });
  });

  it('sends a call to one business when asked to, and only that call', async () => {
    answer = () => saved();
    const variables = { chargeId: 'charge-1', fields: {} };

    await mutate(updateCharge, variables, { businessId: 'business-9' });
    await mutate(updateCharge, variables);

    const businesses = sent.map(({ metadata }) => (metadata as { businessId?: string }).businessId);
    expect(businesses).toEqual(['business-9', undefined]);
  });
});

describe('toSentVariables', () => {
  it('puts dates, addresses and big numbers in their text form, however deep', () => {
    const date = new Date('2026-01-02T03:04:05.000Z');

    expect(
      toSentVariables({
        input: { limit: 12n, rows: [{ valueDate: date }], file: new URL('https://files.test/a') },
        absent: undefined,
        empty: null,
        count: 0,
      }),
    ).toEqual({
      variables: {
        input: {
          limit: '12',
          rows: [{ valueDate: '2026-01-02T03:04:05.000Z' }],
          file: 'https://files.test/a',
        },
        absent: undefined,
        empty: null,
        count: 0,
      },
    });
  });

  it('takes the files out, each under its path, and leaves null in its place', () => {
    const first = new File(['1'], 'first.pdf');
    const second = new File(['2'], 'second.pdf');

    const { variables, uploadables } = toSentVariables({
      documents: [first, second],
      chargeId: 'charge-1',
    });

    expect(variables).toEqual({ documents: [null, null], chargeId: 'charge-1' });
    expect(uploadables?.['variables.documents.0']).toBe(first);
    expect(uploadables?.['variables.documents.1']).toBe(second);
  });
});
