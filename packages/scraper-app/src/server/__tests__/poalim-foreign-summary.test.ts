import { describe, expect, it } from 'vitest';
import { summarizeForeignStatement } from '../scrapers/poalim-foreign-summary.js';

const context = { accountId: '100-123456', range: 'last 12 months' };

describe('summarizeForeignStatement', () => {
  it('counts the transactions of each currency, without a warning', () => {
    const summary = summarizeForeignStatement(
      {
        balancesAndLimitsDataList: [
          { currencySwiftCode: 'USD', transactions: [{}, {}, {}] },
          { currencySwiftCode: 'EUR', transactions: [{}] },
          { currencySwiftCode: 'JPY', transactions: [] },
        ],
      },
      context,
    );
    expect(summary).toEqual({ total: 4, description: 'USD 3, EUR 1, JPY 0' });
  });

  it('warns when no currency has a transaction', () => {
    const summary = summarizeForeignStatement(
      {
        balancesAndLimitsDataList: [
          { currencySwiftCode: 'USD', transactions: [] },
          { currencySwiftCode: null, currencyCode: 27, transactions: null },
        ],
      },
      context,
    );
    expect(summary.total).toBe(0);
    expect(summary.description).toBe('USD 0, 27 0');
    expect(summary.warning).toContain('account 100-123456 (last 12 months)');
    expect(summary.warning).toContain('USD 0, 27 0');
  });

  it('warns when the bank sent no statement', () => {
    expect(summarizeForeignStatement(null, context)).toMatchObject({
      total: 0,
      description: 'no response',
      warning: expect.stringContaining('sent no foreign currency statement'),
    });
  });
});
