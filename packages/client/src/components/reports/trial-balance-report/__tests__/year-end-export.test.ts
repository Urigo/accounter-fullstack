import { describe, expect, it } from 'vitest';
import { yearEndTrialBalanceOf } from '../year-end-export.js';

const year = { fromDate: '2031-01-01', toDate: '2031-12-31' } as const;

describe('yearEndTrialBalanceOf', () => {
  it("is the year and the owner of a whole year's report", () => {
    expect(yearEndTrialBalanceOf({ ...year, ownerIds: ['owner-1'] }, undefined)).toEqual({
      ownerId: 'owner-1',
      year: 2031,
    });
  });

  it('takes the one business in scope when the filter names no owner', () => {
    expect(yearEndTrialBalanceOf(year, ['owner-1'])).toEqual({ ownerId: 'owner-1', year: 2031 });
    expect(yearEndTrialBalanceOf(year, ['owner-1', 'owner-2'])).toBeNull();
    expect(yearEndTrialBalanceOf(year, undefined)).toBeNull();
  });

  it('is nothing for another period, several owners or only some accounts', () => {
    const owner = { ownerIds: ['owner-1'] };
    expect(yearEndTrialBalanceOf({ ...year, ...owner, toDate: '2031-06-30' }, [])).toBeNull();
    expect(yearEndTrialBalanceOf({ ...year, ...owner, toDate: '2032-12-31' }, [])).toBeNull();
    expect(yearEndTrialBalanceOf({ ...owner }, [])).toBeNull();
    expect(yearEndTrialBalanceOf({ ...year, ownerIds: ['owner-1', 'owner-2'] }, [])).toBeNull();
    expect(yearEndTrialBalanceOf({ ...year, ...owner, businessIDs: ['account-1'] }, [])).toBeNull();
  });

  it('is nothing after the income transfer, where the profit and loss accounts are closed', () => {
    const filter = { ...year, ownerIds: ['owner-1'] };
    expect(yearEndTrialBalanceOf({ ...filter, afterIncomeTransfer: true }, [])).toBeNull();
    expect(yearEndTrialBalanceOf({ ...filter, afterIncomeTransfer: false }, [])).not.toBeNull();
  });
});
