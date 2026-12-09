import { describe, expect, it } from 'vitest';
import { suggestDepositName } from '../bank-deposit-name.js';

function tx(
  currency: string,
  eventDate: string,
  effectiveDate: string | null = null,
  accountNumber: string | null = '123456',
) {
  return {
    eventDate,
    effectiveDate,
    amount: { currency },
    account: accountNumber == null ? null : { number: accountNumber },
  };
}

describe('suggestDepositName', () => {
  it('builds {currency}-{date} ({accountNumber})', () => {
    expect(suggestDepositName([tx('ILS', '2026-01-01')])).toBe('ILS-2026-01-01 (123456)');
  });

  it('uses the earliest debit date, falling back to the event date', () => {
    expect(
      suggestDepositName([
        tx('USD', '2026-03-01', '2026-03-02'),
        tx('USD', '2026-02-10', null),
        tx('USD', '2026-01-01', '2026-02-15'),
      ]),
    ).toBe('USD-2026-02-10 (123456)');
  });

  it('uses an earlier suggested open date (earlier unassigned deposit money)', () => {
    expect(suggestDepositName([tx('ILS', '2026-06-01')], '2026-01-15')).toBe(
      'ILS-2026-01-15 (123456)',
    );
  });

  it('keeps the transactions date when the suggested open date is later or missing', () => {
    expect(suggestDepositName([tx('ILS', '2026-06-01')], '2026-07-01')).toBe(
      'ILS-2026-06-01 (123456)',
    );
    expect(suggestDepositName([tx('ILS', '2026-06-01')], null)).toBe('ILS-2026-06-01 (123456)');
  });

  it('omits the account part when there is no single account number', () => {
    expect(suggestDepositName([tx('EUR', '2026-05-05', null, null)])).toBe('EUR-2026-05-05');
    expect(
      suggestDepositName([tx('EUR', '2026-05-05', null, '1'), tx('EUR', '2026-05-06', null, '2')]),
    ).toBe('EUR-2026-05-05');
  });

  it('returns an empty string with no transactions or mixed currencies', () => {
    expect(suggestDepositName([])).toBe('');
    expect(suggestDepositName([tx('ILS', '2026-01-01'), tx('USD', '2026-01-01')])).toBe('');
  });
});
