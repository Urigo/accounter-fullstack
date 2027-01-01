import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { DepreciationCategoryAccountRow } from '../depreciation-category-accounts.helper.js';
import {
  buildOpeningReclassificationDraft,
  type AccountTransfer,
} from '../depreciation-opening-reclassification.helper.js';

const GENERAL = 'account-general';
const COMPUTERS_AD = 'account-computers';
const FURNITURE_AD = 'account-furniture';

const row = (
  categoryId: string,
  year: number,
  accountId: string | null,
): DepreciationCategoryAccountRow => ({
  category_id: categoryId,
  effective_from_year: year,
  accumulated_depreciation_tax_category_id: accountId,
});

const transfer = (
  date: string,
  debitAccountId: string,
  creditAccountId: string,
  amount: number,
): AccountTransfer => ({
  id: `record-${date}-${amount}`,
  chargeId: 'charge',
  date: date as TimelessDateString,
  debitAccountId,
  creditAccountId,
  amount,
  description: null,
});

const build = (overrides: Partial<Parameters<typeof buildOpeningReclassificationDraft>[0]> = {}) =>
  buildOpeningReclassificationDraft({
    year: 2025,
    fallbackAccountId: GENERAL,
    rows: [row('computers', 2025, COMPUTERS_AD), row('furniture', 2025, FURNITURE_AD)],
    openings: [
      { categoryId: 'computers', amount: 4000 },
      { categoryId: 'computers', amount: 1940 },
      { categoryId: 'furniture', amount: 1200 },
    ],
    transfers: [],
    ledgerBalanceOf: () => 0,
    ...overrides,
  });

const lines = (draft: ReturnType<typeof build>) =>
  draft.lines.map(line => [line.debitAccountId, line.creditAccountId, line.amount]);

describe('buildOpeningReclassificationDraft', () => {
  it('debits the old account and credits each new one with the assets of its categories', () => {
    const draft = build();

    expect(draft.date).toBe('2025-01-01');
    expect(lines(draft)).toEqual([
      [GENERAL, COMPUTERS_AD, 5940],
      [GENERAL, FURNITURE_AD, 1200],
    ]);
    expect(draft.groups).toEqual([
      {
        categoryId: 'computers',
        openingAccumulatedDepreciation: 5940,
        accountBeforeId: GENERAL,
        accountFromId: COMPUTERS_AD,
      },
      {
        categoryId: 'furniture',
        openingAccumulatedDepreciation: 1200,
        accountBeforeId: GENERAL,
        accountFromId: FURNITURE_AD,
      },
    ]);
  });

  it('adds up the categories that move between the same two accounts', () => {
    const draft = build({
      rows: [row('computers', 2025, COMPUTERS_AD), row('furniture', 2025, COMPUTERS_AD)],
    });

    expect(lines(draft)).toEqual([[GENERAL, COMPUTERS_AD, 7140]]);
  });

  it('has no line for a category whose account does not change in the year', () => {
    const draft = build({
      rows: [row('computers', 2024, COMPUTERS_AD), row('furniture', 2026, FURNITURE_AD)],
    });

    expect(draft.lines).toEqual([]);
    expect(draft.groups.map(group => [group.accountBeforeId, group.accountFromId])).toEqual([
      [COMPUTERS_AD, COMPUTERS_AD],
      [GENERAL, GENERAL],
    ]);
  });

  it('moves back to the one account from the year a row without an account starts', () => {
    const draft = build({
      rows: [row('computers', 2024, COMPUTERS_AD), row('computers', 2025, null)],
      openings: [{ categoryId: 'computers', amount: 5940 }],
    });

    expect(lines(draft)).toEqual([[COMPUTERS_AD, GENERAL, 5940]]);
  });

  it('takes off what was already moved between the two accounts, net of moves back', () => {
    const draft = build({
      transfers: [
        transfer('2025-01-01', GENERAL, COMPUTERS_AD, 5000),
        transfer('2025-12-31', COMPUTERS_AD, GENERAL, 100),
        transfer('2025-01-01', GENERAL, 'account-unrelated', 50),
      ],
    });

    expect(draft.lines[0]).toEqual({
      debitAccountId: GENERAL,
      creditAccountId: COMPUTERS_AD,
      amount: 1040,
      openingAccumulatedDepreciation: 5940,
      alreadyTransferred: 4900,
    });
    expect(draft.postedTransfers.map(posted => posted.amount)).toEqual([5000, 100]);
  });

  it('keeps a line of zero when everything was already moved, so the transfer is accounted for', () => {
    const draft = build({ transfers: [transfer('2025-01-01', GENERAL, FURNITURE_AD, 1200)] });

    expect(draft.lines[1]).toMatchObject({ amount: 0, alreadyTransferred: 1200 });
  });

  it('turns the line around when more was moved than the asset records give', () => {
    const draft = build({ transfers: [transfer('2025-01-01', GENERAL, FURNITURE_AD, 1500)] });

    expect(lines(draft)[1]).toEqual([FURNITURE_AD, GENERAL, 300]);
  });

  it('compares the ledger of each old account with the asset records', () => {
    const draft = build({ ledgerBalanceOf: accountId => (accountId === GENERAL ? 7500 : 0) });

    expect(draft.balances).toEqual([
      { accountId: GENERAL, ledgerBalance: 7500, assetBasedBalance: 7140, difference: 360 },
    ]);
  });

  it('is empty for a business without assets', () => {
    const draft = build({ openings: [] });

    expect(draft).toMatchObject({ groups: [], lines: [], balances: [], postedTransfers: [] });
  });
});
