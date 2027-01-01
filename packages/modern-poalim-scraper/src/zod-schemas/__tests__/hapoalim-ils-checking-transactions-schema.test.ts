import { describe, expect, it } from 'vitest';
import {
  ilsStatement as statement,
  ilsTransaction as transaction,
} from '../../__tests__/helpers/ils-statement.js';
import {
  HapoalimILSTransactionsCoreSchema,
  HapoalimILSTransactionsStrictSchema,
} from '../hapoalim-ils-checking-transactions-schema.js';
import { validateTwoTier } from '../two-tier.js';

const validate = (raw: unknown) =>
  validateTwoTier(raw, HapoalimILSTransactionsStrictSchema, HapoalimILSTransactionsCoreSchema);

describe('ILS transactions: two tiers', () => {
  it('is valid with no errors for a full statement', () => {
    const raw = statement([transaction]);

    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('keeps a statement with a new field and a new code, naming every change', () => {
    const raw = statement([
      transaction,
      { ...transaction, serialNumber: 2, newField: 'x', commentExistenceSwitch: 1 },
      { ...transaction, serialNumber: 3, newField: 'x' },
    ]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    // how repeated lines collapse is `two-tier.ts`'s business: only check that both are named
    expect(result.errors).toEqual([
      'transactions[1].commentExistenceSwitch: Invalid input: expected 0 (got 1)',
      expect.stringMatching(/^transactions\[[^\]]+\]\.newField: unrecognized key \(×2\)$/),
    ]);
  });

  it('keeps a statement whose optional uploaded field is missing', () => {
    const { formattedValueDate: _omitted, ...withoutValueDate } = transaction;
    const raw = statement([withoutValueDate]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
  });

  it('has no data when a field the server requires is missing: never a partial statement', () => {
    const { textCode: _omitted, ...withoutTextCode } = transaction;

    const result = validate(statement([transaction, withoutTextCode]));

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'transactions[1].textCode: Invalid input: expected number, received undefined',
    );
  });

  it('has no data for an unknown transaction type, which could be a pending row', () => {
    const result = validate(statement([{ ...transaction, transactionType: 'PENDING' }]));

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
  });
});
