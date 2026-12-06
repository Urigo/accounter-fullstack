import { describe, expect, it, vi } from 'vitest';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { updateDocumentTool } from '../documents-edit-write.js';
import { regenerateLedgerTool } from '../ledger-write.js';
import { deleteMiscExpenseTool } from '../misc-expenses-write.js';
import { getMiscExpensesTool } from '../misc-expenses.js';
import { B1, B2, C1, C2, D1, operationClient, runTool } from './review-write-harness.js';

/**
 * Closing a review: list a charge's misc expenses, delete one a real row has replaced, and
 * regenerate the ledger of the charges the edits touched.
 */

const M1 = 'ab000000-0000-4000-8000-000000000001';
const M2 = 'ab000000-0000-4000-8000-000000000002';

type ErrorResult = { code: string; message: string; issues: Array<{ path: string; message: string }> };

function expense(id: string, chargeId = C1) {
  return {
    id,
    chargeId,
    amount: { raw: 153.6, currency: 'USD' },
    creditor: { id: 'cr', name: 'Client' },
    debtor: { id: 'fee', name: 'Fee' },
    description: 'Platform fee',
    invoiceDate: '2026-10-28',
    valueDate: '2026-10-27T00:00:00.000Z',
  };
}

describe('accounter_get_misc_expenses', () => {
  it('lists the misc expenses of each charge and reports ids that are not charges', async () => {
    const { client, captured } = operationClient({
      nodes: [
        { __typename: 'CommonCharge', id: C1, owner: { id: B1 }, miscExpenses: [expense(M1)] },
        null,
      ],
    });
    const result = await runTool(getMiscExpensesTool, { chargeIds: [C1, C2] }, client);

    expect(result.isError).toBeUndefined();
    expect(captured[0]!.variables).toEqual({ chargeIds: [C1, C2] });
    expect(result.structuredContent).toMatchObject({
      miscExpenses: [
        {
          id: M1,
          chargeId: C1,
          ownerId: B1,
          amount: { value: 153.6, currency: 'USD' },
          creditor: { id: 'cr', name: 'Client' },
          debtor: { id: 'fee', name: 'Fee' },
          description: 'Platform fee',
          invoiceDate: '2026-10-28',
        },
      ],
      missingChargeIds: [C2],
      returnedCount: 1,
    });
  });

  it('leaves out a charge of a business outside the requested scope', async () => {
    const { client } = operationClient({
      nodes: [{ __typename: 'CommonCharge', id: C1, owner: { id: B2 }, miscExpenses: [expense(M1)] }],
    });
    const result = await runTool(getMiscExpensesTool, { chargeIds: [C1] }, client);

    expect(result.structuredContent).toMatchObject({ miscExpenses: [], missingChargeIds: [C1] });
  });
});

describe('accounter_delete_misc_expense', () => {
  it('deletes the expense, echoes it as it was and reports what is left on the charge', async () => {
    let deleted = false;
    const { client, mutations } = operationClient({
      node: () => ({
        __typename: 'CommonCharge',
        id: C1,
        miscExpenses: deleted ? [expense(M2)] : [expense(M1), expense(M2)],
      }),
      deleteMiscExpense: () => {
        deleted = true;
        return true;
      },
    });
    const result = await runTool(deleteMiscExpenseTool, { chargeId: C1, miscExpenseId: M1 }, client);

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({ id: M1 });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'delete_misc_expense',
      miscExpenseId: M1,
      chargeId: C1,
      remainingMiscExpenseCount: 1,
      deletedChargeId: null,
      miscExpenses: [{ id: M1, amount: { value: 153.6, currency: 'USD' } }],
    });
  });

  it('reports the charge as deleted when upstream removed it with its last record', async () => {
    let deleted = false;
    const { client } = operationClient({
      node: () => (deleted ? null : { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1)] }),
      deleteMiscExpense: () => {
        deleted = true;
        return true;
      },
    });
    const result = await runTool(deleteMiscExpenseTool, { chargeId: C1, miscExpenseId: M1 }, client);

    expect(result.structuredContent).toMatchObject({
      deletedChargeId: C1,
      remainingMiscExpenseCount: 0,
    });
  });

  it('refuses an expense that is not on the charge, naming the ones that are', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M2)] },
      deleteMiscExpense: true,
    });
    const result = await runTool(deleteMiscExpenseTool, { chargeId: C1, miscExpenseId: M1 }, client);

    expect(result.isError).toBe(true);
    const structured = result.structuredContent as ErrorResult;
    expect(structured.code).toBe('VALIDATION_ERROR');
    expect(structured.issues[0]!.message).toContain(M2);
    expect(mutations()).toHaveLength(0);
  });

  it('refuses a charge that is not found', async () => {
    const { client, mutations } = operationClient({ node: null, deleteMiscExpense: true });
    const result = await runTool(deleteMiscExpenseTool, { chargeId: C1, miscExpenseId: M1 }, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('chargeId');
    expect(mutations()).toHaveLength(0);
  });
});

describe('accounter_regenerate_ledger', () => {
  function ledgerState(
    id: string,
    ledgerCount: number,
    invalidLedger: string,
    errors: string[] = [],
    isBalanced = true,
  ) {
    return {
      __typename: 'CommonCharge',
      id,
      metadata: { ledgerCount, invalidLedger },
      ledger: { balance: { isBalanced }, validate: { errors } },
    };
  }

  it('regenerates every charge and reads back each one, keeping a per-charge error', async () => {
    const { client, captured, mutations } = operationClient({
      regenerateLedgerRecords: [
        { __typename: 'Ledger' },
        { __typename: 'CommonError', message: `Charge with id ${C2} is locked` },
      ],
      nodes: [
        ledgerState(C1, 4, 'VALID'),
        ledgerState(C2, 2, 'INVALID', ['missing counterparty'], false),
      ],
    });
    const result = await runTool(regenerateLedgerTool, { chargeIds: [C1, C2, C1] }, client);

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({ chargeIds: [C1, C2] });
    expect(captured[1]!.variables).toEqual({ chargeIds: [C1, C2] });
    expect(result.structuredContent).toMatchObject({
      action: 'regenerate_ledger',
      requestedCount: 2,
      regeneratedCount: 1,
      failedCount: 1,
      charges: [
        {
          chargeId: C1,
          regenerated: true,
          error: null,
          ledgerCount: 4,
          ledgerStatus: 'VALID',
          needsAttention: false,
          isBalanced: true,
        },
        {
          chargeId: C2,
          regenerated: false,
          error: `Charge with id ${C2} is locked`,
          ledgerStatus: 'INVALID',
          needsAttention: true,
          validationErrors: ['missing counterparty'],
          isBalanced: false,
        },
      ],
    });
  });

  it('goes by the ledger status, not by a balanced ledger, to say a charge needs attention', async () => {
    // What a two-transfer internal charge looked like: every record matched a fresh generation
    // and balanced, but the generator reported an error and the UI showed INVALID.
    const error = 'Internal transfer Charge must include two main transactions';
    const { client } = operationClient({
      regenerateLedgerRecords: [{ __typename: 'Ledger' }],
      nodes: [ledgerState(C1, 11, 'INVALID', [error])],
    });
    const result = await runTool(regenerateLedgerTool, { chargeIds: [C1] }, client);

    expect(result.structuredContent).toMatchObject({
      charges: [
        {
          ledgerStatus: 'INVALID',
          needsAttention: true,
          validationErrors: [error],
          isBalanced: true,
        },
      ],
    });
    expect((result.content[0] as { text: string }).text).toContain('1 still do not validate');
  });

  /**
   * A client whose ledger read answers a GraphQL error, as upstream does for the whole query when
   * one charge's field throws, whenever the read includes a charge in `failingChargeIds`.
   */
  function failingReadClient(failingChargeIds: string[], message = 'Unexpected error.') {
    const reads: string[][] = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as {
        query: string;
        variables: { chargeIds: string[] };
      };
      if (body.query.trimStart().startsWith('mutation')) {
        const results = body.variables.chargeIds.map(() => ({ __typename: 'Ledger' }));
        return { ok: true, status: 200, json: async () => ({ data: { regenerateLedgerRecords: results } }) };
      }
      const ids = body.variables.chargeIds;
      reads.push(ids);
      const json = ids.some(id => failingChargeIds.includes(id))
        ? { errors: [{ message, path: ['nodes', 0, 'ledger', 'balance'] }], data: null }
        : { data: { nodes: ids.map(id => ledgerState(id, 3, 'VALID')) } };
      return { ok: true, status: 200, json: async () => json };
    });
    const client = new UpstreamGraphQLClient({
      endpoint: 'http://localhost:4000/graphql',
      timeoutMs: 1000,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    return { client, reads, fetchImpl };
  }

  it('keeps a regeneration that went through when reading the charge back fails', async () => {
    const { client, fetchImpl } = failingReadClient([C1]);
    const result = await runTool(regenerateLedgerTool, { chargeIds: [C1] }, client);

    expect(result.isError).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.structuredContent).toMatchObject({
      requestedCount: 1,
      regeneratedCount: 1,
      failedCount: 0,
      charges: [
        {
          chargeId: C1,
          regenerated: true,
          error: null,
          ledgerCount: null,
          ledgerStatus: null,
          needsAttention: null,
          validationErrors: [],
          isBalanced: null,
          readBackError: 'Unexpected error.',
        },
      ],
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain('the ledger status of 1 could not be read back');
    expect(text).not.toContain('still do not validate');
  });

  it('reads the charges one by one when one of them fails the read, keeping the others', async () => {
    const { client, reads } = failingReadClient([C2]);
    const result = await runTool(regenerateLedgerTool, { chargeIds: [C1, C2] }, client);

    expect(result.isError).toBeUndefined();
    expect(reads).toEqual(expect.arrayContaining([[C1, C2], [C1], [C2]]));
    expect(reads).toHaveLength(3);
    expect(result.structuredContent).toMatchObject({
      regeneratedCount: 2,
      charges: [
        {
          chargeId: C1,
          regenerated: true,
          ledgerCount: 3,
          ledgerStatus: 'VALID',
          needsAttention: false,
          isBalanced: true,
          readBackError: null,
        },
        {
          chargeId: C2,
          regenerated: true,
          ledgerStatus: null,
          needsAttention: null,
          readBackError: 'Unexpected error.',
        },
      ],
    });
  });

  it('reports neither the misleading isValid nor the per-entity balances', async () => {
    const { client, captured } = operationClient({
      regenerateLedgerRecords: [{ __typename: 'Ledger' }],
      nodes: [ledgerState(C1, 4, 'VALID')],
    });
    const result = await runTool(regenerateLedgerTool, { chargeIds: [C1] }, client);

    const row = (result.structuredContent as { charges: Array<Record<string, unknown>> }).charges[0]!;
    expect(row).not.toHaveProperty('isValid');
    expect(row).not.toHaveProperty('unbalancedEntities');
    expect(captured[1]!.query).not.toMatch(/\bisValid\b|\bunbalancedEntities\b/);
  });
});

describe('accounter_update_document echo', () => {
  it('reads back the fields of a document that is not a financial document', async () => {
    const { client } = operationClient({
      updateDocument: {
        __typename: 'UpdateDocumentSuccessfulResult',
        deletedChargeId: null,
        document: {
          __typename: 'Unprocessed',
          id: D1,
          documentType: 'OTHER',
          charge: { id: C2 },
          serialNumber: '1052939832',
          date: '2026-10-26',
          amount: { raw: 10000, currency: 'USD' },
          vat: null,
          creditor: null,
          debtor: null,
        },
      },
    });
    const result = await runTool(updateDocumentTool, { documentId: D1, chargeId: C2 }, client);

    expect(result.structuredContent).toMatchObject({
      documents: [
        {
          id: D1,
          chargeId: C2,
          serialNumber: '1052939832',
          date: '2026-10-26',
          amount: { value: 10000, currency: 'USD' },
        },
      ],
    });
  });

  it('asks upstream for those fields on every kind of document', async () => {
    const { client, captured } = operationClient({ updateDocument: null });
    await runTool(updateDocumentTool, { documentId: D1, chargeId: C2 }, client);

    for (const kind of ['FinancialDocument', 'Unprocessed', 'OtherDocument']) {
      expect(captured[0]!.query).toMatch(new RegExp(`on ${kind} \\{\\s+serialNumber`));
    }
  });
});
