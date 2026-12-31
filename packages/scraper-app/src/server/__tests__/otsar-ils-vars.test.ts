import { describe, expect, it } from 'vitest';
import { otsarIlsVars } from '../graphql/mutations.js';
import type { OtsarHahayalIlsData } from '../scrapers/otsar-hahayal.js';

const upload = (transaction: Record<string, unknown>) =>
  otsarIlsVars([
    {
      account: { account: '123456', branch: '001' },
      accountType: 409,
      transactions: [transaction],
    },
  ] as unknown as OtsarHahayalIlsData[]).transactions;

describe('otsarIlsVars', () => {
  it('sends an empty string for the texts the bank left null', () => {
    expect(upload({ CustomerName: null, Name: null, TransactionReason: null })).toEqual([
      expect.objectContaining({ customerName: '', name: '', transactionReason: '' }),
    ]);
  });

  it('keeps the texts the bank filled in', () => {
    expect(upload({ CustomerName: 'Customer', Name: 'Name', TransactionReason: 'Reason' })).toEqual([
      expect.objectContaining({
        customerName: 'Customer',
        name: 'Name',
        transactionReason: 'Reason',
      }),
    ]);
  });
});
