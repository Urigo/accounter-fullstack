import { describe, expect, it } from 'vitest';
import {
  HapoalimSecuritiesInfoStrictSchema,
  validateSecuritiesInfo,
} from '../hapoalim-securities-info-schema.js';
import { issueLines, summariseLines } from '../two-tier.js';

// Most cases hold in both tiers; the strict schema is the one they check unless they say otherwise.
const HapoalimSecuritiesInfoSchema = HapoalimSecuritiesInfoStrictSchema;
const twoTier = validateSecuritiesInfo;
/** The readable lines of a strict failure. */
const strictLines = (raw: unknown) => {
  const result = HapoalimSecuritiesInfoStrictSchema.safeParse(raw);
  return result.success ? [] : summariseLines(issueLines(result.error.issues));
};

// Synthetic fixtures only — never lifted from a real bank capture.
const equity = {
  '-Key': '1234567',
  EngName: 'Example Corp',
  HebName: 'אקזמפל',
  ItemType: 'Equity',
  IsEtf: false,
  IsForeign: true,
  CurrencyCode: 'USD',
  Exchange: 'NYQ',
  EquityType: 1,
  AllowedOrderDirection: 'BuyAndSell',
  EquitySubType: 1,
  EngSymbol: 'EXMP',
  HebSymbol: 'EXMP',
  Symbol: 'EXMP',
  ExpirationDate: null,
  StockType: 'Equity',
  CreationEquityNum: null,
  ContractType: null,
};

// The bank sends nulls rather than omitting keys; local funds have no symbols.
const fund = {
  ...equity,
  '-Key': '7654321',
  EngName: 'Example Fund',
  ItemType: 'Fund',
  IsEtf: null,
  IsForeign: false,
  CurrencyCode: 'ILS',
  Exchange: '',
  EquityType: 5,
  AllowedOrderDirection: null,
  EquitySubType: 12,
  EngSymbol: null,
  HebSymbol: null,
  Symbol: null,
  StockType: null,
};

function response(securities: unknown[], extra: Record<string, unknown> = {}) {
  return {
    View: {
      Meta: { '-AsOfDate': '2024-01-15T17:14:14.1886720+02:00', Security: securities },
      Account: null,
      ...extra,
    },
  };
}

/** A response with no `View.Account` at all. */
function withoutAccount(securities: unknown[]) {
  const {
    View: { Account: _dropped, ...view },
  } = response(securities);
  return { View: view };
}

describe('HapoalimSecuritiesInfoStrictSchema and validateSecuritiesInfo', () => {
  it('accepts a fully-populated security', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse(response([equity]));
    expect(result.success).toBe(true);
    expect(result.data?.View.Meta.Security).toHaveLength(1);
  });

  it('accepts nulls on every nullable field', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse(response([fund]));
    expect(result.success).toBe(true);
    expect(result.data?.View.Meta.Security[0]?.AllowedOrderDirection).toBeNull();
  });

  it('accepts an empty securities list', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse(response([]));
    expect(result.success).toBe(true);
  });

  // Accounts with no securities portfolio omit Security entirely.
  it('normalises a missing Security array to [] rather than failing', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse({
      View: { Meta: { '-AsOfDate': '2024-01-15T17:14:14.1886720+02:00' }, Account: null },
    });
    expect(result.success).toBe(true);
    expect(result.data?.View.Meta.Security).toEqual([]);
  });

  it('still requires -AsOfDate when Security is absent', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse({ View: { Meta: {} } });
    expect(result.success).toBe(false);
  });

  it('preserves unmodelled View siblings (Account, Orders) rather than rejecting them', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse(
      response([equity], {
        Account: { OnlineValue: 1, AccountPosition: null },
        Orders: { Rezef: { Order: [] } },
      }),
    );
    expect(result.success).toBe(true);
    expect(result.data?.View).toHaveProperty('Account');
    expect(result.data?.View).toHaveProperty('Orders');
  });

  it('rejects an unknown key on a security, so bank-side additions surface', () => {
    expect(strictLines(response([{ ...equity, SomeNewBankField: 'x' }]))).toEqual([
      'View.Meta.Security[0].SomeNewBankField: unrecognized key',
    ]);
  });

  it('wraps a lone security into an array', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse({
      View: {
        Meta: { '-AsOfDate': '2024-01-15T17:14:14.1886720+02:00', Security: equity },
        Account: null,
      },
    });
    expect(result.success).toBe(true);
    expect(result.data?.View.Meta.Security).toHaveLength(1);
  });

  it("normalises Security: '' to []", () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse({
      View: {
        Meta: { '-AsOfDate': '2024-01-15T17:14:14.1886720+02:00', Security: '' },
        Account: null,
      },
    });
    expect(result.success).toBe(true);
    expect(result.data?.View.Meta.Security).toEqual([]);
  });

  it('reports an unknown key in View or at the top, and still returns the data', () => {
    const raw = { ...response([equity], { NewSection: {} }), Extra: 1 };
    const result = twoTier(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(['View.NewSection: unrecognized key', 'Extra: unrecognized key']);
    expect(result.data?.View).toHaveProperty('NewSection');
  });

  it('rejects a security missing a required field', () => {
    const { EngName: _dropped, ...withoutEngName } = equity;
    expect(strictLines(response([withoutEngName]))).toEqual([
      'View.Meta.Security[0].EngName: Invalid input: expected string, received undefined',
    ]);
  });

  describe('View.Account.AccountPosition.Balance', () => {
    // A holding row with every field the bank sends, with demo values.
    const balance = {
      EquityNumber: '99000001',
      BaseRate: 100,
      LastRate: 101,
      MorningNV: 10.5,
      MorningVL: 1050,
      OnlineNV: 10.5,
      OnlineVL: 1060.5,
      OnlineNisVL: 4000,
      AvailableNV: 10.5,
      AveragePrice: 90,
      MorningAveragePrice: 90,
      AveragePriceVL: 945,
      IsAdjustedAvgPrice: false,
      CurrencyCode: 'USD',
      Source: 'FN',
      SubAccount: '0',
      DelayInMin: 0,
      ProfitLoss: 100,
      LienNv: 0,
      LoanNv: 0,
      Key: null,
      ExpiryDate: null,
      ValueDate: '2026-01-08T00:00:00+02:00',
      Product: 'DEMO',
      Group: null,
      BaseRateChangePercentage: 1,
      Rating: 3,
      RatingVL: 1,
      SubAccountName: null,
      AveragePriceProfitLoss: 115.5,
      AveragePriceProfitLossNis: 400,
      AveragePriceProfitLossPercentage: 12.22,
      OnlinePercentage: 100,
    };
    const withAccount = (account: unknown) => response([equity], { Account: account });

    it('accepts a full holding row, and leaves the account totals unmodelled', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ OnlineValue: 1, AccountPosition: { Balance: [balance] } }),
      );
      expect(result.success).toBe(true);
      const rows = result.data?.View.Account?.AccountPosition.Balance;
      expect(rows?.[0]?.OnlineNV).toBe(10.5);
      expect(result.data?.View.Account).toHaveProperty('OnlineValue', 1);
    });

    it('keeps the data of a row with an unknown field, flagged invalid, naming the field', () => {
      const raw = withAccount({ AccountPosition: { Balance: [{ ...balance, NewField: 1 }] } });
      const result = twoTier(raw);
      expect(result.isValid).toBe(false);
      expect(result.errors).toEqual([
        'View.Account.AccountPosition.Balance[0].NewField: unrecognized key',
      ]);
      expect(result.data?.View.Account?.AccountPosition.Balance[0]).toMatchObject({
        OnlineNV: 10.5,
        NewField: 1,
      });
    });

    it('keeps the data of a row missing fields or with changed unused types', () => {
      const raw = withAccount({
        AccountPosition: {
          Balance: [{ EquityNumber: '99000002', OnlineNV: null, Source: 'XX' }],
        },
      });
      const result = twoTier(raw);
      expect(result.isValid).toBe(false);
      expect(result.errors).toEqual(
        expect.arrayContaining([
          'View.Account.AccountPosition.Balance[0].OnlineNV: Invalid input: expected number, received null',
          expect.stringMatching(/^View\.Account\.AccountPosition\.Balance\[0\]\.Source: /),
          'View.Account.AccountPosition.Balance[0].Group: Invalid input: expected string, received undefined',
        ]),
      );
      expect(result.data?.View.Account?.AccountPosition.Balance[0]?.EquityNumber).toBe('99000002');
    });

    it('drops View.Account, keeping Meta, when a used field of a row has the wrong type', () => {
      const other = { ...balance, EquityNumber: '99000002' };
      const raw = withAccount({
        AccountPosition: { Balance: [{ ...balance, OnlineNV: '10.5' }, other] },
      });
      const result = twoTier(raw);
      expect(result.isValid).toBe(false);
      // No partial list: the other, valid holding is not returned on its own either.
      expect(result.data?.View.Account).toBeNull();
      expect(result.data?.View.Meta.Security).toHaveLength(1);
      expect(result.errors).toEqual([
        'View.Account: the holdings could not be read, so View.Account is null and this response carries no holdings.',
        'View.Account.AccountPosition.Balance[0].OnlineNV: Invalid input: expected number, received string',
      ]);
    });

    it.each([
      [
        'a numeric EquityNumber',
        { AccountPosition: { Balance: [{ ...balance, EquityNumber: 99000001 }] } },
      ],
      ['Account: a string', 'x'],
      ['AccountPosition: a number', { AccountPosition: 5 }],
      ['Balance: [5]', { AccountPosition: { Balance: [5] } }],
    ])('keeps Meta and nulls View.Account for %s', (_label, account) => {
      const result = twoTier(withAccount(account));
      expect(result.isValid).toBe(false);
      expect(result.data?.View.Meta.Security).toHaveLength(1);
      expect(result.data?.View.Account).toBeNull();
      expect(result.errors?.[0]).toMatch(/^View\.Account: the holdings could not be read/);
    });

    it('reports a missing View.Account and leaves it out of the data', () => {
      const result = twoTier(withoutAccount([equity]));
      // Reported, but nothing is made up for it: no snapshot is taken.
      expect(result).toMatchObject({
        isValid: false,
        errors: ['View.Account: missing: holdings not read for this account'],
      });
      expect(result.data?.View).not.toHaveProperty('Account');
      expect(result.data?.View.Meta.Security).toHaveLength(1);
    });

    it('keeps the data, Meta and holdings, when a Meta security gains a field', () => {
      const raw = response([{ ...equity, SomeNewBankField: 'x' }], {
        Account: { AccountPosition: { Balance: [balance] } },
      });
      const result = twoTier(raw);
      expect(result.isValid).toBe(false);
      expect(result.errors).toEqual(['View.Meta.Security[0].SomeNewBankField: unrecognized key']);
      expect(result.data?.View.Meta.Security[0]).toMatchObject({ SomeNewBankField: 'x' });
      expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([balance]);
    });

    it.each([
      [
        'a used field of another type',
        [{ ...equity, EngName: 5 }],
        'View.Meta.Security[0].EngName: Invalid input: expected string, received number',
      ],
      [
        'a Security that is not a list of objects',
        5,
        'View.Meta.Security[0]: Invalid input: expected object, received number',
      ],
    ])('drops the whole response when Meta fails its core: %s', (_label, security, line) => {
      const raw = {
        View: {
          Meta: { '-AsOfDate': '2024-01-15T17:14:14.1886720+02:00', Security: security },
          Account: { AccountPosition: { Balance: [balance] } },
        },
      };
      const result = twoTier(raw);
      expect(result).toMatchObject({ data: null, isValid: false });
      expect(result.errors).toContain(line);
    });

    it('wraps a lone row into an array', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: { Balance: balance } }),
      );
      expect(result.success).toBe(true);
      expect(result.data?.View.Account?.AccountPosition.Balance).toHaveLength(1);
    });

    // A renamed key must not read as an account that sold everything.
    it.each([
      [
        'AccountPosition renamed',
        { Positions: { Balance: [balance] } },
        "View.Account.AccountPosition: missing: without AccountPosition the holdings cannot be told from an empty account (null, '' or [] would mean none)",
      ],
      [
        'Balance renamed',
        { AccountPosition: { Balances: [balance] } },
        "View.Account.AccountPosition.Balance: missing: without Balance the holdings cannot be told from an empty account (null, '' or [] would mean none)",
      ],
      [
        'Balance renamed in one position of several',
        { AccountPosition: [{ Balance: [balance] }, { Balances: [balance] }] },
        "View.Account.AccountPosition[1].Balance: missing: without Balance the holdings cannot be told from an empty account (null, '' or [] would mean none)",
      ],
    ])('makes the holdings unreadable, not empty, with %s', (_label, account, line) => {
      const result = twoTier(withAccount(account));
      expect(result.isValid).toBe(false);
      expect(result.data?.View.Account).toBeNull();
      expect(result.data?.View.Meta.Security).toHaveLength(1);
      expect(result.errors).toEqual([
        'View.Account: the holdings could not be read, so View.Account is null and this response carries no holdings.',
        line,
      ]);
    });

    it.each([
      ['null', null],
      ["''", ''],
    ])("reads the bank's Account: %s as an empty portfolio, valid", (_label, account) => {
      expect(HapoalimSecuritiesInfoSchema.safeParse(withAccount(account)).success).toBe(true);
      const result = twoTier(withAccount(account));
      expect(result).toMatchObject({ isValid: true, errors: null });
      expect(result.data?.View.Account).toEqual({ AccountPosition: { Balance: [] } });
    });

    it.each([
      ['null', null],
      ["''", ''],
      ['[]', []],
    ])('reads AccountPosition: %s and Balance: %s as no holdings, valid', (_label, empty) => {
      for (const account of [{ AccountPosition: empty }, { AccountPosition: { Balance: empty } }]) {
        const result = twoTier(withAccount(account));
        expect(result).toMatchObject({ isValid: true, errors: null });
        expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([]);
      }
    });

    it('normalises AccountPosition: null to an empty Balance', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(withAccount({ AccountPosition: null }));
      expect(result.success).toBe(true);
      expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([]);
    });

    it('normalises Balance: null to []', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: { Balance: null } }),
      );
      expect(result.success).toBe(true);
      expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([]);
    });

    it("normalises AccountPosition: '' to an empty Balance", () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(withAccount({ AccountPosition: '' }));
      expect(result.success).toBe(true);
      expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([]);
    });

    it("normalises Balance: '' to []", () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: { Balance: '' } }),
      );
      expect(result.success).toBe(true);
      expect(result.data?.View.Account?.AccountPosition.Balance).toEqual([]);
    });

    it('puts the rows of several positions together in one Balance list', () => {
      const other = { ...balance, EquityNumber: '99000002' };
      const third = { ...balance, EquityNumber: '99000003' };
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({
          AccountPosition: [
            { Balance: [balance, other] },
            // A lone row, and a position with no rows at all.
            { Balance: third },
            { Balance: '' },
          ],
        }),
      );
      expect(result.success).toBe(true);
      expect(
        result.data?.View.Account?.AccountPosition.Balance.map(
          (row: { EquityNumber: string }) => row.EquityNumber,
        ),
      ).toEqual(['99000001', '99000002', '99000003']);
    });

    it('skips a null position in an AccountPosition array', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: [null, { Balance: [balance] }] }),
      );
      expect(result.success).toBe(true);
      expect(
        result.data?.View.Account?.AccountPosition.Balance.map(
          (row: { EquityNumber: string }) => row.EquityNumber,
        ),
      ).toEqual(['99000001']);
    });

    it.each([['x'], [5]])(
      'rejects a malformed position (%s) in an AccountPosition array',
      position => {
        const result = HapoalimSecuritiesInfoSchema.safeParse(
          withAccount({ AccountPosition: [position] }),
        );
        expect(result.success).toBe(false);
      },
    );

    it('still checks the rows of several positions', () => {
      const { EquityNumber: _dropped, ...withoutKey } = balance;
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: [{ Balance: [balance] }, { Balance: [withoutKey] }] }),
      );
      expect(result.success).toBe(false);
    });

    it('flags a response without Account in the strict tier', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(withoutAccount([equity]));
      expect(result.success).toBe(false);
      expect(strictLines(withoutAccount([equity]))).toEqual([
        'View.Account: missing: holdings not read for this account',
      ]);
    });

    it('rejects a row without EquityNumber', () => {
      const { EquityNumber: _dropped, ...withoutKey } = balance;
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: { Balance: [withoutKey] } }),
      );
      expect(result.success).toBe(false);
    });

    it('rejects a typed field of the wrong type', () => {
      const result = HapoalimSecuritiesInfoSchema.safeParse(
        withAccount({ AccountPosition: { Balance: [{ ...balance, OnlineNV: '10.5' }] } }),
      );
      expect(result.success).toBe(false);
    });

    it('nulls View.Account for a row without EquityNumber in the core too', () => {
      const { EquityNumber: _dropped, ...withoutKey } = balance;
      const result = twoTier(withAccount({ AccountPosition: { Balance: [withoutKey] } }));
      expect(result.data?.View.Account).toBeNull();
    });

    it.each([['x'], [5]])(
      'nulls View.Account for a malformed position (%s) in the core too, naming it',
      position => {
        const result = twoTier(
          withAccount({ AccountPosition: [{ Balance: [balance] }, position] }),
        );
        expect(result.data?.View.Account).toBeNull();
        expect(result.errors).toContain(
          `View.Account.AccountPosition[1]: Invalid input: expected a position object, received ${typeof position}`,
        );
      },
    );
  });

  it('rejects a response without Meta', () => {
    const result = HapoalimSecuritiesInfoSchema.safeParse({ View: { Account: {} } });
    expect(result.success).toBe(false);
  });
});
