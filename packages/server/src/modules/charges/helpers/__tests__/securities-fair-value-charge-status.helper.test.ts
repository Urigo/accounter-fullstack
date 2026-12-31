import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEodPricesProvider } from '../../../foreign-securities/providers/security-eod-prices.provider.js';
import { SecurityMarketPricesProvider } from '../../../foreign-securities/providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from '../../../foreign-securities/providers/security-prices.provider.js';
import { isChargeLocked } from '../../../ledger/helpers/ledger-lock.js';
import { buildSecuritiesFairValueLedger } from '../../../ledger/helpers/securities-fair-value-inputs.helper.js';
import { fairValueChargeDescription } from '../../../ledger/helpers/securities-fair-value-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../ledger/helpers/utils.helper.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import type { IGetChargesByIdsResult } from '../../types.js';
import { assessSecuritiesFairValueCharge } from '../securities-fair-value-charge-status.helper.js';

/**
 * A booked securities fair value charge is out of date when the holdings or the 31/12 prices it was
 * generated from change (#5850). The securities, their executions and prices live in memory here;
 * "generating" stores what the charge's ledger generation would store at that moment.
 */

vi.mock('../../../ledger/helpers/ledger-lock.js', () => ({ isChargeLocked: vi.fn() }));
vi.mock('../../../ledger/helpers/misc-expenses-ledger.helper.js', () => ({
  generateMiscExpensesLedger: vi.fn(async () => []),
}));

const OWNER_ID = 'b0000000-0000-4000-8000-000000000001';
const CHARGE_ID = 'c1000000-0000-4000-8000-000000000001';
const YEAR = 2024;
const USD_LABEL = 'דולר ארה"ב';

const ADMIN_CONTEXT = {
  ownerId: OWNER_ID,
  defaultLocalCurrency: Currency.Ils,
  ledgerLock: undefined,
  foreignSecurities: {
    taxCategories: {
      FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'tax-category-adjustment',
      FOREIGN_SECURITIES_FAIR_VALUE_GAIN: 'tax-category-gain',
      FOREIGN_SECURITIES_FAIR_VALUE_LOSS: 'tax-category-loss',
    },
  },
} as unknown as AdminContext;

const CHARGE = {
  id: CHARGE_ID,
  owner_id: OWNER_ID,
  user_description: fairValueChargeDescription(YEAR),
} as IGetChargesByIdsResult;

type FakeSecurity = { id: string; name: string; units: number; cost: number };

let securities: FakeSecurity[];
let prices: Map<string, { price: string; currency: string }>;
let storedRecords: IGetLedgerRecordsByChargesIdsResult[];

function buyOf({ id, units, cost }: FakeSecurity) {
  return {
    id: `execution-${id}`,
    owner_id: OWNER_ID,
    trade_date: '2024-01-10',
    trade_type: 'קניה',
    security: id,
    nv: String(units),
    transaction_type: 'קניה',
    trade_price: String(cost / units),
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: String(-cost),
    net_value_settlement_currency: String(-cost),
    net_value_nis: String(-cost * 3.6),
    is_cancel_transaction: 'לא',
    payment_type: null,
    trade_gross_value_trade_currency: null,
    bank_number: 12,
    branch_number: 600,
    account_number: 111_111,
  };
}

const injector = {
  get: (token: unknown) => {
    switch (token) {
      case SecurityBusinessesProvider:
        return {
          getAllSecurityBusinesses: async () =>
            securities.map(security => ({
              id: security.id,
              owner_id: OWNER_ID,
              is_tradable: true,
              isin: null,
              eng_name: security.name,
              symbol: null,
              currency_code: 'USD',
            })),
        };
      case ForeignSecuritiesProvider:
        return {
          getExecutionsBySecurityBusiness: async () =>
            new Map(securities.map(security => [security.id, [buyOf(security)]])),
        };
      case SecurityPricesProvider:
        return { getPricesByOwnerAndDate: async () => prices };
      case SecurityMarketPricesProvider:
        return {
          getMarketPrice: async () => null,
          getMarketPriceGap: async () => ({ hasPoalimKey: false, firstPriceAfter: null }),
        };
      case SecurityEodPricesProvider:
        // no EODHD close either, so a holding without an entered price has none
        return {
          eodPriceLoader: { loadMany: async (keys: unknown[]) => keys.map(() => null) },
        };
      case ExchangeProvider:
        return { getExchangeRates: async () => 3.6 };
      case LedgerProvider:
        return { getLedgerRecordsByChargesIdLoader: { load: async () => storedRecords } };
      default:
        throw new Error(`Unexpected provider ${String(token)}`);
    }
  },
} as unknown as Injector;

/** Stores what the charge's ledger generation stores now: generating or regenerating the charge */
async function generateCharge() {
  const { ledgerEntries } = await buildSecuritiesFairValueLedger(injector, {
    ownerId: OWNER_ID,
    chargeId: CHARGE_ID,
    year: YEAR,
    defaultLocalCurrency: Currency.Ils,
    taxCategories: ADMIN_CONTEXT.foreignSecurities.taxCategories,
  });
  storedRecords = ledgerProtoToRecordsConverter(ledgerEntries);
}

const assess = () => assessSecuritiesFairValueCharge(injector, CHARGE, ADMIN_CONTEXT, YEAR);

const ALPHA: FakeSecurity = { id: 'security-alpha', name: 'Alpha Fund', units: 10, cost: 1000 };
const BETA: FakeSecurity = { id: 'security-beta', name: 'Beta Bond', units: 5, cost: 500 };

beforeEach(() => {
  vi.mocked(isChargeLocked).mockResolvedValue(false);
  securities = [ALPHA];
  prices = new Map([[ALPHA.id, { price: '120', currency: 'USD' }]]);
  storedRecords = [];
});

describe('assessSecuritiesFairValueCharge', () => {
  it('reports a charge generated from the current data as up to date and final', async () => {
    await generateCharge();

    const status = await assess();

    expect(status).toMatchObject({
      upToDate: true,
      final: true,
      addedSecurities: [],
      removedSecurities: [],
      changedSecurities: [],
      otherChanges: false,
      missingPrices: [],
      issues: [],
      locked: false,
    });
  });

  it('reports a holding added with a 31/12 price as out of date, and up to date once regenerated', async () => {
    await generateCharge();
    securities = [ALPHA, BETA];
    prices.set(BETA.id, { price: '90', currency: 'USD' });

    const status = await assess();
    expect(status.upToDate).toBe(false);
    expect(status.final).toBe(false);
    expect(status.addedSecurities).toEqual(['Beta Bond']);
    expect(status.changedSecurities).toEqual([]);

    await generateCharge();
    expect(await assess()).toMatchObject({ upToDate: true, final: true });
  });

  it('reports a changed price as a changed security', async () => {
    await generateCharge();
    prices.set(ALPHA.id, { price: '80', currency: 'USD' });

    const status = await assess();

    expect(status.upToDate).toBe(false);
    expect(status.changedSecurities).toEqual(['Alpha Fund']);
    expect(status.addedSecurities).toEqual([]);
    expect(status.removedSecurities).toEqual([]);
  });

  it('reports a holding whose price was deleted as removed, and names it as missing a price', async () => {
    securities = [ALPHA, BETA];
    prices.set(BETA.id, { price: '90', currency: 'USD' });
    await generateCharge();
    prices.delete(BETA.id);

    const status = await assess();

    expect(status.upToDate).toBe(false);
    expect(status.removedSecurities).toEqual(['Beta Bond']);
    expect(status.missingPrices).toEqual([
      expect.objectContaining({ securityBusinessId: BETA.id, name: 'Beta Bond' }),
    ]);
  });

  it('keeps a charge with a holding that has no 31/12 price from being final, and names the holding', async () => {
    securities = [ALPHA, BETA];
    await generateCharge();

    const status = await assess();

    // nothing changed since it was generated, but Beta Bond is left out of it
    expect(status.upToDate).toBe(true);
    expect(status.final).toBe(false);
    expect(status.missingPrices.map(missing => missing.name)).toEqual(['Beta Bond']);
    expect(status.missingPrices[0]!.reason).toContain('Bank Hapoalim');
    expect(status.issues).toEqual([]);
  });

  it('reports a charge on or before the ledger lock as locked', async () => {
    vi.mocked(isChargeLocked).mockResolvedValue(true);
    await generateCharge();
    prices.set(ALPHA.id, { price: '80', currency: 'USD' });

    expect(await assess()).toMatchObject({ upToDate: false, locked: true });
  });
});

describe('a charge generated before its year ended', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is an estimate, and out of date once the year ends even at the same price', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-09-15T10:00:00Z') });
    await generateCharge();
    // the measurement and its reversal both say so
    expect(storedRecords.map(({ description }) => description)).toEqual([
      expect.stringMatching(/^\(estimate\) /),
      expect.stringMatching(/^\(estimate\) /),
    ]);
    expect(await assess()).toMatchObject({ upToDate: true, estimate: true, final: false });

    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    expect(await assess()).toMatchObject({
      upToDate: false,
      estimate: false,
      final: false,
      addedSecurities: [],
      removedSecurities: [],
      changedSecurities: ['Alpha Fund'],
    });

    await generateCharge();
    expect(await assess()).toMatchObject({ upToDate: true, estimate: false, final: true });
  });
});
