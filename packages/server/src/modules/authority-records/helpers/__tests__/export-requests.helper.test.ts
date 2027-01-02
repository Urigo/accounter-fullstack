import { describe, expect, it } from 'vitest';
import { exportRequests } from '../export-requests.helper.js';
import { AUTHORITY_ACCOUNT_KINDS, viewsOfAccount } from '../views.helper.js';
import { ACCOUNT, snapshot } from './fixtures.js';

const request = (overrides: Partial<Parameters<typeof exportRequests>[0]> = {}) =>
  exportRequests({
    snapshots: [],
    accountKindOf: id => (id === ACCOUNT ? 'VAT' : undefined),
    accountKinds: ['VAT'],
    today: '2026-07-31',
    ...overrides,
  });

describe('exportRequests', () => {
  it('asks for every export of a file that was never loaded', () => {
    const requests = request();
    expect(requests.map(item => item.view.key).sort()).toEqual(
      viewsOfAccount('VAT')
        .map(view => view.key)
        .sort(),
    );
    expect(requests.every(item => item.reason === 'NEVER_LOADED' && item.lastAsOfDate === null)).toBe(true);
    // The first export of the movements covers the years since the file was opened.
    expect(requests.find(item => item.view.key === 'VAT_DETAILED_MOVEMENTS')?.wholeHistory).toBe(true);
    expect(requests.find(item => item.view.key === 'VAT_BALANCE_BY_YEAR')?.wholeHistory).toBe(false);
  });

  it('asks again once the newest export is too old', () => {
    const fresh = request({ snapshots: [snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-06-30' })] });
    expect(fresh.find(item => item.view.key === 'VAT_BALANCE_BY_YEAR')).toBeUndefined();

    const stale = request({
      snapshots: [
        snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2025-12-31' }),
        snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-03-31' }),
      ],
    });
    expect(stale.find(item => item.view.key === 'VAT_BALANCE_BY_YEAR')).toMatchObject({
      reason: 'TOO_OLD',
      lastAsOfDate: '2026-03-31',
      // 122 days since the end of March, and a quarter's export is due after 100.
      daysOverdue: 22,
      wholeHistory: false,
    });
  });

  it('does not count a draft, or a snapshot of a file that is not the business’s', () => {
    const requests = request({
      snapshots: [
        snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-07-30', status: 'DRAFT' }),
        snapshot({ viewKey: 'VAT_BALANCE_BY_TOPIC', asOfDate: '2026-07-30', accountId: 'somebody-else' }),
      ],
    });
    expect(requests.find(item => item.view.key === 'VAT_BALANCE_BY_YEAR')?.reason).toBe('NEVER_LOADED');
    expect(requests.find(item => item.view.key === 'VAT_BALANCE_BY_TOPIC')?.reason).toBe('NEVER_LOADED');
  });

  it('never asks a person for what Accounter reads itself', () => {
    const requests = request({ accountKinds: AUTHORITY_ACCOUNT_KINDS });
    expect(requests.some(item => item.view.accountKind === 'COMPANY_RECORD')).toBe(false);
    expect(requests.some(item => item.view.accountKind === 'NATIONAL_INSURANCE')).toBe(true);
  });

  it('lists what was never loaded before what is overdue, the most overdue first', () => {
    const requests = request({
      snapshots: [
        snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-03-31' }),
        snapshot({ viewKey: 'VAT_BALANCE_BY_TOPIC', asOfDate: '2026-01-31' }),
      ],
    });
    const reasons = requests.map(item => item.reason);
    expect(reasons.lastIndexOf('NEVER_LOADED')).toBeLessThan(reasons.indexOf('TOO_OLD'));
    expect(requests.filter(item => item.reason === 'TOO_OLD').map(item => item.view.key)).toEqual([
      'VAT_BALANCE_BY_TOPIC',
      'VAT_BALANCE_BY_YEAR',
    ]);
  });

  it('does not ask again for a view that is only exported when something happens', () => {
    const requests = request({
      accountKindOf: () => 'INCOME_TAX',
      accountKinds: ['INCOME_TAX'],
      snapshots: [snapshot({ viewKey: 'INCOME_TAX_ASSESSMENT_NOTICE', asOfDate: '2020-01-01' })],
    });
    expect(requests.find(item => item.view.key === 'INCOME_TAX_ASSESSMENT_NOTICE')).toBeUndefined();
  });
});
