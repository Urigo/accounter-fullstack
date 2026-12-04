import { describe, expect, it } from 'vitest';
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
  it('regenerates every charge and reads back each one, keeping a per-charge error', async () => {
    const { client, captured, mutations } = operationClient({
      regenerateLedgerRecords: [
        { __typename: 'Ledger' },
        { __typename: 'CommonError', message: `Charge with id ${C2} is locked` },
      ],
      nodes: [
        {
          __typename: 'CommonCharge',
          id: C1,
          metadata: { ledgerCount: 4, invalidLedger: 'VALID' },
          ledger: {
            balance: { isBalanced: true, unbalancedEntities: [] },
            validate: { isValid: true, errors: [] },
          },
        },
        {
          __typename: 'CommonCharge',
          id: C2,
          metadata: { ledgerCount: 2, invalidLedger: 'INVALID' },
          ledger: {
            balance: {
              isBalanced: false,
              unbalancedEntities: [
                { entity: { id: 'e1', name: 'Client' }, balance: { raw: 15, currency: 'ILS' } },
              ],
            },
            validate: { isValid: false, errors: ['missing counterparty'] },
          },
        },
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
          isValid: true,
          isBalanced: true,
        },
        {
          chargeId: C2,
          regenerated: false,
          error: `Charge with id ${C2} is locked`,
          isValid: false,
          validationErrors: ['missing counterparty'],
          isBalanced: false,
          unbalancedEntities: [
            { entity: { id: 'e1', name: 'Client' }, balance: { value: 15, currency: 'ILS' } },
          ],
        },
      ],
    });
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
