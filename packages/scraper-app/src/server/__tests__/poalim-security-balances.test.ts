import { describe, expect, it } from 'vitest';
import type { HapoalimSecuritiesInfo } from '@accounter/modern-poalim-scraper';
import { poalimSecurityBalancesSnapshot } from '../poalim-security-balances.js';

// Invented account, keys and figures.
const ACCOUNT = { bankNumber: 12, branchNumber: 600, accountNumber: 123_456 };
const SCRAPED_AT = new Date('2026-03-04T10:15:00.000Z');

function info(account: unknown, withAccount = true): HapoalimSecuritiesInfo {
  return {
    View: {
      Meta: { '-AsOfDate': '2026-03-04T12:15:00+02:00', Security: [] },
      ...(withAccount ? { Account: account } : {}),
    },
  } as unknown as HapoalimSecuritiesInfo;
}

const HOLDING = {
  EquityNumber: '99000001',
  OnlineNV: 10.5,
  MorningNV: 10,
  LastRate: 1234.5,
  BaseRate: 1200,
  OnlineVL: 129.62,
  OnlineNisVL: 129.62,
  AveragePrice: 1100,
  AveragePriceVL: 115.5,
  CurrencyCode: 'ILS',
  Source: 'TA',
  SubAccount: '1',
  DelayInMin: 20,
};

describe('poalimSecurityBalancesSnapshot', () => {
  it('maps every holding, stamped with the account and the response time', () => {
    const result = poalimSecurityBalancesSnapshot(
      info({ AccountPosition: { Balance: [HOLDING] } }),
      ACCOUNT,
      SCRAPED_AT,
    );
    expect(result.warning).toBeUndefined();
    expect(result.snapshot).toEqual({
      ...ACCOUNT,
      scrapedAt: '2026-03-04T10:15:00.000Z',
      balances: [
        {
          securityKey: '99000001',
          units: 10.5,
          morningUnits: 10,
          lastRate: 1234.5,
          baseRate: 1200,
          value: 129.62,
          valueIls: 129.62,
          averagePrice: 1100,
          averagePriceValue: 115.5,
          currencyCode: 'ILS',
          source: 'TA',
          subAccount: '1',
          delayInMin: 20,
        },
      ],
    });
  });

  it('sends an empty snapshot for an account that holds nothing', () => {
    const result = poalimSecurityBalancesSnapshot(
      info({ AccountPosition: { Balance: [] } }),
      ACCOUNT,
      SCRAPED_AT,
    );
    expect(result.snapshot?.balances).toEqual([]);
    expect(result.warning).toBeUndefined();
  });

  it('sends nothing, with a warning, when the holdings could not be read', () => {
    const result = poalimSecurityBalancesSnapshot(info(null), ACCOUNT, SCRAPED_AT);
    expect(result.snapshot).toBeNull();
    expect(result.warning).toMatch(/NOT uploaded for account 600-123456/);
  });

  it('sends nothing, with a warning, when View.Account is absent', () => {
    const result = poalimSecurityBalancesSnapshot(info(undefined, false), ACCOUNT, SCRAPED_AT);
    expect(result.snapshot).toBeNull();
    expect(result.warning).toMatch(/NOT uploaded.*View\.Account is missing/);
  });

  it('sends nothing, with a warning, when the securities info itself is missing', () => {
    const result = poalimSecurityBalancesSnapshot(null, ACCOUNT, SCRAPED_AT);
    expect(result.snapshot).toBeNull();
    expect(result.warning).toMatch(/NOT uploaded/);
  });

  it('sends nothing for the account when one holding has no units, rather than zero it', () => {
    const { OnlineNV: _units, ...noUnits } = HOLDING;
    const result = poalimSecurityBalancesSnapshot(
      info({ AccountPosition: { Balance: [HOLDING, { ...noUnits, EquityNumber: '99000002' }] } }),
      ACCOUNT,
      SCRAPED_AT,
    );
    expect(result.snapshot).toBeNull();
    expect(result.warning).toMatch(/NOT uploaded.*holding 2 has no readable units/);
  });

  it('sends nothing for the account when a holding lacks a stored field, rather than null it', () => {
    const { AveragePriceVL: _renamed, ...renamed } = HOLDING;
    const result = poalimSecurityBalancesSnapshot(
      info({
        AccountPosition: {
          Balance: [HOLDING, { ...renamed, EquityNumber: '99000002', AvgPriceValue: 115.5 }],
        },
      }),
      ACCOUNT,
      SCRAPED_AT,
    );
    expect(result.snapshot).toBeNull();
    expect(result.warning).toBe(
      "Holdings snapshot NOT uploaded for account 600-123456: holding 2 has no AveragePriceVL field. The bank changed its holdings format; this account's holdings will not upload until the scraper app is updated.",
    );
  });

  it.each([
    ['LastRate', '1234.5', 'a number'],
    ['DelayInMin', 1.5, 'an integer'],
    ['Source', 7, 'text'],
    // Part of the holding's identity: a null would store it again as another holding.
    ['SubAccount', null, 'text'],
  ])(
    'sends nothing for the account when a holding has a %s of another type',
    (field, value, kind) => {
      const result = poalimSecurityBalancesSnapshot(
        info({ AccountPosition: { Balance: [{ ...HOLDING, [field]: value }] } }),
        ACCOUNT,
        SCRAPED_AT,
      );
      expect(result.snapshot).toBeNull();
      expect(result.warning).toBe(
        `Holdings snapshot NOT uploaded for account 600-123456: holding 1 has an unreadable ${field} (not ${kind}). The bank changed its holdings format; this account's holdings will not upload until the scraper app is updated.`,
      );
      // Neither the key nor the value is in the warning.
      expect(result.warning).not.toContain('99000001');
      expect(result.warning).not.toContain(String(value));
    },
  );

  it('sends an explicit null as null: the bank saying it has none', () => {
    const result = poalimSecurityBalancesSnapshot(
      info({
        AccountPosition: {
          Balance: [{ ...HOLDING, LastRate: null, AveragePrice: null, CurrencyCode: null }],
        },
      }),
      ACCOUNT,
      SCRAPED_AT,
    );
    expect(result.warning).toBeUndefined();
    expect(result.snapshot?.balances[0]).toMatchObject({
      lastRate: null,
      averagePrice: null,
      currencyCode: null,
      baseRate: 1200,
    });
  });
});
