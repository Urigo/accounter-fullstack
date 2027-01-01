import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { billedAmount, contentKey, isForAmount } from './document-content.helper.js';

const input = (overrides: object = {}): DocumentIssueInput =>
  ({
    client: { id: 'client', name: 'Client' },
    type: 'PROFORMA',
    date: '2026-12-01',
    currency: 'USD',
    description: 'GraphQL Hive Pro Plan - November 2026',
    remarks: null,
    income: [{ price: 1000, quantity: 1 }],
    ...overrides,
  }) as unknown as DocumentIssueInput;

afterEach(() => {
  vi.useRealTimers();
});

describe('billedAmount', () => {
  it('is what the lines come to, less the discount, and the payments of a receipt', () => {
    const income = [
      { price: 100, quantity: 2 },
      { price: 0.1, quantity: 3 },
    ];
    expect(billedAmount(input({ income }))).toBeCloseTo(200.3);
    expect(
      billedAmount(input({ income, discount: { type: 'PERCENTAGE', amount: 50 } })),
    ).toBeCloseTo(100.15);
    expect(billedAmount(input({ income, discount: { type: 'SUM', amount: 50 } }))).toBeCloseTo(
      150.3,
    );
    const payment = [{ price: 70 }, { price: 30 }];
    expect(billedAmount(input({ type: 'RECEIPT', payment }))).toBe(100);
    expect(billedAmount(input({ type: 'INVOICE_RECEIPT', payment }))).toBe(1000);
  });
});

describe('isForAmount', () => {
  it('takes the total of a document, with its VAT or before it', () => {
    const document = { total_amount: 1180, vat_amount: 180 };
    expect([1180, 1000, 1000.004, 1000.02, 180].map(sum => isForAmount(document, sum))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(isForAmount({ total_amount: null, vat_amount: null }, 7)).toBe(false);
  });
});

describe('contentKey', () => {
  it('is one for the same document sent again', () => {
    for (const again of [
      input(),
      input({ description: ' GraphQL  Hive pro plan - November 2026 ' }),
      input({ remarks: '' }),
      // Two ways to say the same sum
      input({ income: [{ price: 500, quantity: 2 }] }),
      // Who it is sent to, and what is only ours, does not make it another document
      input({ client: { id: 'client', name: 'Renamed', emails: ['new@client.test'] } }),
      input({ billing: { contractId: 'contract', issueMonth: '2026-11-01' } }),
    ]) {
      expect(contentKey(again)).toBe(contentKey(input()));
    }
  });

  it('is another for a document that differs in what it bills', () => {
    const others = [
      input({ client: { id: 'another' } }),
      input({ type: 'INVOICE' }),
      input({ date: '2026-12-02' }),
      input({ date: null }),
      input({ currency: 'EUR' }),
      input({ description: 'GraphQL Hive Pro Plan - December 2026' }),
      input({ remarks: 'PO 7' }),
      input({ income: [{ price: 1000.01, quantity: 1 }] }),
      input({ payment: [{ price: 1000 }] }),
      input({ discount: { type: 'SUM', amount: 1 } }),
    ];
    expect(new Set([input(), ...others].map(contentKey)).size).toBe(others.length + 1);
  });

  it('stays the same past midnight when the document has no date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-12-31T12:00:00Z');
    const before = contentKey(input({ date: null }));
    vi.setSystemTime('2027-01-01T12:00:00Z');
    expect(contentKey(input({ date: null }))).toBe(before);
  });
});
