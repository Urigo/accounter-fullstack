import type { Injector } from 'graphql-modules';
import type { SecuritiesTaxCategoryKey } from '../../../__generated__/types.js';
import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import type { Currency } from '../../../shared/enums.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { compareTimelessDates } from '../../../shared/helpers/timeless-date.js';
import type { LedgerProto, TimelessDateString } from '../../../shared/types/index.js';
import type { SecuritiesTaxCategoryIds } from '../../admin-context/helpers/securities-context.helper.js';
import { EODHD_PROVIDER } from '../../app-providers/eodhd-client.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { buildSecurityBusinessName } from '../../foreign-securities/helpers/security-business-name.helper.js';
import {
  eodPriceCurrency,
  eodPriceUnit,
} from '../../foreign-securities/helpers/security-eod-prices.helper.js';
import {
  marketPriceCurrency,
  marketUnitPrice,
} from '../../foreign-securities/helpers/security-market-price.helper.js';
import {
  loadedSeriesExchangeSource,
  resolveSeriesExchanges,
} from '../../foreign-securities/helpers/security-series-exchange.helper.js';
import { detectSecuritySplitEvents } from '../../foreign-securities/helpers/security-splits.helper.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEodPricesProvider } from '../../foreign-securities/providers/security-eod-prices.provider.js';
import { SecurityMarketPricesProvider } from '../../foreign-securities/providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from '../../foreign-securities/providers/security-prices.provider.js';
import {
  buildFairValueLedgerEntries,
  fairValueDates,
  holdingCurrencyOf,
  measureSecuritiesFairValue,
  missingFairValueTaxCategories,
  type FairValuePriceOptions,
  type SecurityEodPriceInput,
  type SecurityFairValueInput,
  type SecurityMarketPriceGap,
  type SecurityMarketPriceInput,
  type SecurityMissingFairValuePrice,
} from './securities-fair-value-ledger.helper.js';
import { isYearEndEstimate, latestKnownDate } from './year-end-estimate.helper.js';

/**
 * The owner's Marketable securities, each with its execution history, the price entered for the
 * measurement date and, when none was, the bank's market price on or before it and the market-data
 * provider's (EODHD's) close on or before it: what the fair value charge measures and the year-end
 * prices screen lists.
 * Long-Term Investments securities stay at cost and are left out.
 *
 * For an estimate of a date that has not passed, the provider's latest close is read too.
 */
export async function loadSecuritiesFairValueInputs(
  injector: Injector,
  ownerId: string,
  measurementDate: TimelessDateString,
  { estimate = false }: FairValuePriceOptions = {},
): Promise<SecurityFairValueInput[]> {
  const [securityBusinesses, executionsByBusinessId, prices] = await Promise.all([
    injector.get(SecurityBusinessesProvider).getAllSecurityBusinesses(),
    injector.get(ForeignSecuritiesProvider).getExecutionsBySecurityBusiness(),
    injector.get(SecurityPricesProvider).getPricesByOwnerAndDate(ownerId, measurementDate),
  ]);

  // only this owner's securities: the read scope may span several businesses
  const marketPrices = injector.get(SecurityMarketPricesProvider);
  // a fund series exchange carries lots in from an old series, tradable or not
  const seriesExchangeSource = loadedSeriesExchangeSource(
    securityBusinesses
      .filter(security => security.owner_id === ownerId)
      .map(security =>
        (executionsByBusinessId.get(security.id) ?? []).filter(
          execution => execution.owner_id === ownerId,
        ),
      ),
  );
  const measured = securityBusinesses
    .filter(security => security.owner_id === ownerId && security.is_tradable)
    .map(security => ({
      security,
      price: prices.get(security.id),
      history: (executionsByBusinessId.get(security.id) ?? []).filter(
        execution => execution.owner_id === ownerId,
      ),
    }));
  // The provider's close stands in when the bank's price cannot be used, and checks it when it
  // can: read for every security with no price entered, in one batch, so the closes still to
  // fetch are asked of the provider together
  const eodPriceById = await loadEodPrices(
    injector.get(SecurityEodPricesProvider),
    measured
      .filter(({ price, history }) => !price && history.length > 0)
      .map(({ security }) => security.id),
    measurementDate,
    estimate,
  );
  return Promise.all(
    measured.map(async ({ security, price, history }): Promise<SecurityFairValueInput> => {
      // the bank's price is the fallback: read only when none was entered and there is a history
      let marketPrice: SecurityMarketPriceInput | null = null;
      let marketPriceGap: SecurityMarketPriceGap | null = null;
      if (!price && history.length > 0) {
        const market = await marketPrices.getMarketPrice(security, measurementDate);
        if (market) {
          marketPrice = {
            price: marketUnitPrice(market),
            currency: marketPriceCurrency(market.currencyCode),
            date: market.date,
            splitAdjustmentConfirmed: market.splitAdjustmentConfirmed,
          };
        } else {
          // none on or before the date: find out why, for the message
          const gap = await marketPrices.getMarketPriceGap(security, measurementDate);
          marketPriceGap = { hasBankKey: gap.hasPoalimKey, firstPriceAfter: gap.firstPriceAfter };
        }
      }
      const eodPrice = eodPriceById.get(security.id) ?? null;
      const input: SecurityFairValueInput = {
        securityBusinessId: security.id,
        name: buildSecurityBusinessName({
          isin: security.isin,
          engName: security.eng_name,
          symbol: security.symbol,
        }),
        currencyCode: (security.currency_code as Currency | null) ?? null,
        history,
        price: price ? { price: Number(price.price), currency: price.currency as Currency } : null,
        marketPrice,
        marketPriceGap,
        eodPrice,
        splitDates: eodPrice ? splitDatesOf(history) : [],
      };
      const currency = holdingCurrencyOf(input);
      if (currency && history.length > 0) {
        input.seriesExchanges = await resolveSeriesExchanges(
          history,
          currency,
          seriesExchangeSource,
        );
      }
      return input;
    }),
  );
}

/**
 * The provider's close of each security on or before the date, per unit in the main unit of its
 * currency (pence into pounds), by security id. A security with none is left out, and so is one
 * whose read fails: the provider is a fallback, and must not stop a charge that another price can
 * measure.
 *
 * Nothing is read until the date has passed, except for an estimate: before it the last stored close
 * is today's, not the year-end's.
 */
async function loadEodPrices(
  eodPrices: SecurityEodPricesProvider,
  securityBusinessIds: readonly string[],
  date: TimelessDateString,
  estimate: boolean,
): Promise<Map<string, SecurityEodPriceInput>> {
  const byId = new Map<string, SecurityEodPriceInput>();
  if (
    securityBusinessIds.length === 0 ||
    (!estimate &&
      compareTimelessDates(date, instantToTimelessDate(new Date(), TENANT_TIMEZONE)) >= 0)
  ) {
    return byId;
  }
  const loaded = await eodPrices.eodPriceLoader.loadMany(
    securityBusinessIds.map(securityBusinessId => ({ securityBusinessId, date })),
  );
  for (const [index, stored] of loaded.entries()) {
    const securityBusinessId = securityBusinessIds[index]!;
    if (stored instanceof Error) {
      console.error(`Reading the EODHD close of security ${securityBusinessId} failed`, stored);
    } else if (stored) {
      byId.set(securityBusinessId, {
        price: stored.close / eodPriceUnit(stored.currency).divider,
        currency: eodPriceCurrency(stored.currency),
        date: stored.date,
        fetchedThroughDate: stored.fetchedThroughDate,
        provider: EODHD_PROVIDER,
        symbol: stored.symbol,
      });
    }
  }
  return byId;
}

/** The dates the bank booked a split of the security on, splits of an unreadable ratio included */
function splitDatesOf(
  history: Parameters<typeof detectSecuritySplitEvents>[0],
): TimelessDateString[] {
  const { splits, rejected } = detectSecuritySplitEvents(history);
  return [...splits, ...rejected].flatMap(split => [
    split.date,
    ...split.bookings.map(booking => booking.date),
  ]);
}

/**
 * The holding currencies' rates to the local currency on the measurement date. A rate that cannot
 * be fetched is left out: the measurement reports it per security.
 */
export async function loadFairValueRates(
  injector: Injector,
  inputs: readonly SecurityFairValueInput[],
  measurementDate: TimelessDateString,
  defaultLocalCurrency: Currency,
): Promise<Map<Currency, number>> {
  const currencies = new Set(
    inputs.map(holdingCurrencyOf).filter((currency): currency is Currency => !!currency),
  );
  const rates = new Map<Currency, number>();
  await Promise.all(
    [...currencies].map(async currency => {
      if (currency === defaultLocalCurrency) {
        rates.set(currency, 1);
        return;
      }
      try {
        rates.set(
          currency,
          await injector
            .get(ExchangeProvider)
            .getExchangeRates(currency, defaultLocalCurrency, latestKnownDate(measurementDate)),
        );
      } catch {
        // reported per security by the measurement
      }
    }),
  );
  return rates;
}

/**
 * The fair value entries a charge of the year would book now, from the current holdings, executions
 * and 31/12 prices: what the charge's ledger generation stores, apart from its misc expenses. With
 * a fair value tax category unset, nothing is measured and its key is listed. Until the date passes
 * it is an estimate, at the latest known prices and rates.
 */
export async function buildSecuritiesFairValueLedger(
  injector: Injector,
  params: {
    ownerId: string;
    chargeId: string;
    year: number;
    defaultLocalCurrency: Currency;
    taxCategories: SecuritiesTaxCategoryIds;
  },
): Promise<{
  ledgerEntries: LedgerProto[];
  errors: string[];
  missingTaxCategories: SecuritiesTaxCategoryKey[];
  missingPrices: SecurityMissingFairValuePrice[];
}> {
  const { taxCategories } = params;
  const missingTaxCategories = missingFairValueTaxCategories(taxCategories);
  if (missingTaxCategories.length > 0) {
    return { ledgerEntries: [], errors: [], missingTaxCategories, missingPrices: [] };
  }
  const { measurementDate, reversalDate } = fairValueDates(params.year);
  const estimate = isYearEndEstimate(measurementDate);
  const inputs = await loadSecuritiesFairValueInputs(injector, params.ownerId, measurementDate, {
    estimate,
  });
  const rates = await loadFairValueRates(
    injector,
    inputs,
    measurementDate,
    params.defaultLocalCurrency,
  );
  const { measurements, errors, missingPrices } = measureSecuritiesFairValue({
    inputs,
    measurementDate,
    rates,
    estimate,
  });
  const ledgerEntries = buildFairValueLedgerEntries({
    measurements,
    measurementDate,
    reversalDate,
    taxCategories: {
      adjustment: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT!,
      gain: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_GAIN!,
      loss: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_LOSS!,
    },
    defaultLocalCurrency: params.defaultLocalCurrency,
    ownerId: params.ownerId,
    chargeId: params.chargeId,
  });
  return { ledgerEntries, errors, missingTaxCategories, missingPrices };
}
