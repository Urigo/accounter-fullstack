import { describe, expect, it } from 'vitest';
import { updateDocumentTool } from '../documents-edit-write.js';
import { regenerateLedgerTool } from '../ledger-write.js';
import {
  createMiscExpenseTool,
  deleteMiscExpenseTool,
  updateMiscExpenseTool,
} from '../misc-expenses-write.js';
import { getMiscExpensesTool } from '../misc-expenses.js';
import { B1, B2, C1, C2, D1, operationClient, runTool } from './review-write-harness.js';

/**
 * Closing a review: list a charge's misc expenses, add or correct one, delete one a real row has
 * replaced, and regenerate the ledger of the charges the edits touched.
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

const PARTY_A = 'bb000000-0000-4000-8000-00000000000a';
const PARTY_B = 'bb000000-0000-4000-8000-00000000000b';

type Variables = Record<string, unknown>;

describe('accounter_create_misc_expense', () => {
  const args = {
    chargeId: C1,
    creditorId: PARTY_A,
    debtorId: PARTY_B,
    amount: 42.5,
    currency: 'EUR',
    invoiceDate: '2026-09-30',
    valueDate: '2026-09-29',
    description: 'Card processing fee',
  };

  function created(fields: Variables) {
    return {
      id: M1,
      chargeId: C1,
      amount: { raw: fields.amount, currency: fields.currency },
      creditor: { id: PARTY_A, name: 'Payments Co' },
      debtor: { id: PARTY_B, name: 'Fees' },
      description: fields.description ?? null,
      invoiceDate: fields.invoiceDate,
      valueDate: fields.valueDate,
    };
  }

  it('reads the charge, inserts the expense and echoes it as upstream returned it', async () => {
    const { client, captured, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [] },
      insertMiscExpense: (variables: Variables) => created(variables.fields as Variables),
    });
    const result = await runTool(createMiscExpenseTool, args, client);

    expect(result.isError).toBeUndefined();
    expect(captured[0]!.variables).toEqual({ chargeId: C1 });
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({
      chargeId: C1,
      fields: {
        creditorId: PARTY_A,
        debtorId: PARTY_B,
        amount: 42.5,
        currency: 'EUR',
        description: 'Card processing fee',
        invoiceDate: '2026-09-30',
        valueDate: '2026-09-29T00:00:00.000Z',
      },
    });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'create_misc_expense',
      miscExpenseId: M1,
      chargeId: C1,
      miscExpenses: [
        {
          id: M1,
          chargeId: C1,
          amount: { value: 42.5, currency: 'EUR' },
          creditor: { id: PARTY_A, name: 'Payments Co' },
          debtor: { id: PARTY_B, name: 'Fees' },
          description: 'Card processing fee',
          invoiceDate: '2026-09-30',
          valueDate: '2026-09-29T00:00:00.000Z',
        },
      ],
    });
  });

  it('leaves out an omitted description and sends a date-time with an offset as UTC', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [] },
      insertMiscExpense: (variables: Variables) => created(variables.fields as Variables),
    });
    const { description: _description, ...rest } = args;
    await runTool(
      createMiscExpenseTool,
      { ...rest, valueDate: '2026-09-29T10:15:00+03:00' },
      client,
    );

    const fields = mutations()[0]!.variables.fields as Variables;
    expect(fields).not.toHaveProperty('description');
    expect(fields.valueDate).toBe('2026-09-29T07:15:00.000Z');
  });

  it('refuses a charge that is not found, before writing', async () => {
    const { client, mutations } = operationClient({ node: null, insertMiscExpense: null });
    const result = await runTool(createMiscExpenseTool, args, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('chargeId');
    expect(mutations()).toHaveLength(0);
  });

  it('refuses the same entity as creditor and debtor before any round trip', async () => {
    const { client, captured } = operationClient({});
    const result = await runTool(createMiscExpenseTool, { ...args, debtorId: PARTY_A }, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).code).toBe('VALIDATION_ERROR');
    expect(captured).toHaveLength(0);
  });

  it.each([
    ['a zero amount', { amount: 0 }],
    ['an impossible invoice date', { invoiceDate: '2026-02-30' }],
    ['a value date that is not a date', { valueDate: 'yesterday' }],
    ['a date-time without an offset', { valueDate: '2026-09-29T10:15:00' }],
    ['an impossible value date', { valueDate: '2026-02-30' }],
    ['an unknown currency', { currency: 'XYZ' }],
  ])('refuses %s before any round trip', async (_label, override) => {
    const { client, captured } = operationClient({});
    const result = await runTool(createMiscExpenseTool, { ...args, ...override }, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).code).toBe('VALIDATION_ERROR');
    expect(captured).toHaveLength(0);
  });
});

describe('accounter_update_misc_expense', () => {
  function updatedFrom(base: ReturnType<typeof expense>, fields: Variables) {
    return {
      ...base,
      chargeId: (fields.chargeId as string | undefined) ?? base.chargeId,
      amount: {
        raw: (fields.amount as number | undefined) ?? base.amount.raw,
        currency: (fields.currency as string | undefined) ?? base.amount.currency,
      },
      description: (fields.description as string | undefined) ?? base.description,
    };
  }

  it('sends only the fields passed and echoes the expense as it now stands and as it was', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1), expense(M2)] },
      updateMiscExpense: (variables: Variables) =>
        updatedFrom(expense(M1), variables.fields as Variables),
    });
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, amount: 99.5, description: 'Corrected fee' },
      client,
    );

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({
      id: M1,
      fields: { amount: 99.5, description: 'Corrected fee' },
    });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'update_misc_expense',
      miscExpenseId: M1,
      chargeId: C1,
      movedFromChargeId: null,
      deletedChargeId: null,
      updatedFields: ['amount', 'description'],
      previous: {
        id: M1,
        amount: { value: 153.6, currency: 'USD' },
        description: 'Platform fee',
      },
      miscExpenses: [
        {
          id: M1,
          chargeId: C1,
          amount: { value: 99.5, currency: 'USD' },
          description: 'Corrected fee',
        },
      ],
    });
  });

  it('sends a bare value date as midnight UTC', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1)] },
      updateMiscExpense: expense(M1),
    });
    await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, valueDate: '2026-10-30' },
      client,
    );

    expect(mutations()[0]!.variables).toEqual({
      id: M1,
      fields: { valueDate: '2026-10-30T00:00:00.000Z' },
    });
  });

  it('refuses a call that changes nothing, before any round trip', async () => {
    const { client, captured } = operationClient({});
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1 },
      client,
    );

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).code).toBe('VALIDATION_ERROR');
    expect(captured).toHaveLength(0);
  });

  it('refuses an expense that is not on the charge, naming the ones that are', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M2)] },
      updateMiscExpense: expense(M1),
    });
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, amount: 10 },
      client,
    );

    expect(result.isError).toBe(true);
    const structured = result.structuredContent as ErrorResult;
    expect(structured.issues[0]!.path).toBe('miscExpenseId');
    expect(structured.issues[0]!.message).toContain(M2);
    expect(mutations()).toHaveLength(0);
  });

  it('refuses a creditor that is already the debtor', async () => {
    const { client, mutations } = operationClient({
      node: { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1)] },
      updateMiscExpense: expense(M1),
    });
    // The fixture's debtor is `fee`.
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, creditorId: 'fee' },
      client,
    );

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('debtorId');
    expect(mutations()).toHaveLength(0);
  });

  it('moves the expense, and reports the former charge upstream deleted as empty', async () => {
    let moved = false;
    const { client, captured, mutations } = operationClient({
      node: (variables: Variables) => {
        if (variables.chargeId === C2) {
          return {
            __typename: 'CommonCharge',
            id: C2,
            miscExpenses: moved ? [expense(M1, C2)] : [],
          };
        }
        return moved ? null : { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1)] };
      },
      updateMiscExpense: (variables: Variables) => {
        moved = true;
        return updatedFrom(expense(M1), variables.fields as Variables);
      },
    });
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, moveToChargeId: C2 },
      client,
    );

    expect(result.isError).toBeUndefined();
    // The expense's charge, the target, the mutation, then the former charge again.
    expect(captured.map(call => call.variables)).toEqual([
      { chargeId: C1 },
      { chargeId: C2 },
      { id: M1, fields: { chargeId: C2 } },
      { chargeId: C1 },
    ]);
    expect(mutations()).toHaveLength(1);
    expect(result.structuredContent).toMatchObject({
      chargeId: C2,
      movedFromChargeId: C1,
      deletedChargeId: C1,
      updatedFields: ['moveToChargeId'],
      miscExpenses: [{ id: M1, chargeId: C2 }],
    });
  });

  it('leaves deletedChargeId null when the former charge still has records', async () => {
    const { client } = operationClient({
      node: (variables: Variables) => ({
        __typename: 'CommonCharge',
        id: variables.chargeId,
        miscExpenses: variables.chargeId === C1 ? [expense(M1), expense(M2)] : [],
      }),
      updateMiscExpense: (variables: Variables) =>
        updatedFrom(expense(M1), variables.fields as Variables),
    });
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, moveToChargeId: C2 },
      client,
    );

    expect(result.structuredContent).toMatchObject({
      movedFromChargeId: C1,
      deletedChargeId: null,
    });
  });

  it('refuses a move to a charge that is not in scope, before writing', async () => {
    const { client, mutations } = operationClient({
      node: (variables: Variables) =>
        variables.chargeId === C1
          ? { __typename: 'CommonCharge', id: C1, miscExpenses: [expense(M1)] }
          : null,
      updateMiscExpense: expense(M1),
    });
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, moveToChargeId: C2 },
      client,
    );

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('moveToChargeId');
    expect(mutations()).toHaveLength(0);
  });

  it('refuses a move to the charge the expense is already on, before any round trip', async () => {
    const { client, captured } = operationClient({});
    const result = await runTool(
      updateMiscExpenseTool,
      { chargeId: C1, miscExpenseId: M1, moveToChargeId: C1 },
      client,
    );

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('moveToChargeId');
    expect(captured).toHaveLength(0);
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
