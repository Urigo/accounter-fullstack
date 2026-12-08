import type { SecuritiesTaxCategoryKey } from '../../../../../__generated__/types.js';
import type { Currency } from '../../../../../shared/enums.js';
import type { LedgerProto } from '../../../../../shared/types/index.js';
import { securitiesTaxCategoryLabel } from '../../../../admin-context/helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../../exchange-rates/providers/exchange.provider.js';
import { buildSecurityBusinessName } from '../../../../foreign-securities/helpers/security-business-name.helper.js';
import { ForeignSecuritiesProvider } from '../../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityPricesProvider } from '../../../../foreign-securities/providers/security-prices.provider.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import {
  buildFairValueLedgerEntries,
  fairValueDates,
  fairValueYearOfDescription,
  holdingCurrencyOf,
  measureSecuritiesFairValue,
  type SecurityFairValueInput,
} from '../../../helpers/securities-fair-value-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import type { LedgerGenerator } from '../../../types.js';

const FAIR_VALUE_TAX_CATEGORY_KEYS = [
  'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
  'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
  'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
] as const satisfies readonly SecuritiesTaxCategoryKey[];

/**
 * The year-end fair value charge of Marketable securities (שערוך שווי הוגן): each Marketable
 * security held on 31/12 is measured at its 31/12 price, entered on the security's page, against
 * the FIFO cost of the units held, and the difference is booked to the fair value adjustment and an
 * unrealized gain or loss. Every entry is reversed on 1/1 of the next year, so the annual reports
 * of the year show the holdings at fair value while every later computation (sales, exchange
 * revaluation, next year's measurement) keeps working from cost.
 *
 * Long-Term Investments securities stay at cost and are not measured.
 */
export const generateLedgerRecordsForSecuritiesFairValue: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  context,
) => {
  try {
    const { injector } = context;
    const year = fairValueYearOfDescription(charge.user_description);
    if (!year) {
      return {
        __typename: 'CommonError',
        message: `Securities fair value charge description must include the year it measures`,
      };
    }
    const { measurementDate, reversalDate } = fairValueDates(year);

    const {
      defaultLocalCurrency,
      foreignSecurities: { taxCategories },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

    const errors = new Set<string>();
    const missingSecuritiesTaxCategories = FAIR_VALUE_TAX_CATEGORY_KEYS.filter(
      key => !taxCategories[key],
    );
    for (const key of missingSecuritiesTaxCategories) {
      errors.add(
        `Missing securities tax category "${securitiesTaxCategoryLabel(key)}" — set it from the charge's ledger errors to book the securities fair value`,
      );
    }

    const ledgerEntries: LedgerProto[] = [];

    if (missingSecuritiesTaxCategories.length === 0) {
      const [securityBusinesses, executionsByBusinessId, prices] = await Promise.all([
        injector.get(SecurityBusinessesProvider).getAllSecurityBusinesses(),
        injector.get(ForeignSecuritiesProvider).getExecutionsBySecurityBusiness(),
        injector
          .get(SecurityPricesProvider)
          .getPricesByOwnerAndDate(charge.owner_id, measurementDate),
      ]);

      // only this charge owner's Marketable securities: the read scope may span several businesses
      const inputs: SecurityFairValueInput[] = securityBusinesses
        .filter(security => security.owner_id === charge.owner_id && security.is_tradable)
        .map(security => {
          const price = prices.get(security.id);
          return {
            securityBusinessId: security.id,
            name: buildSecurityBusinessName({
              isin: security.isin,
              engName: security.eng_name,
              symbol: security.symbol,
            }),
            currencyCode: (security.currency_code as Currency | null) ?? null,
            history: (executionsByBusinessId.get(security.id) ?? []).filter(
              execution => execution.owner_id === charge.owner_id,
            ),
            price: price
              ? { price: Number(price.price), currency: price.currency as Currency }
              : null,
          };
        });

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
                .getExchangeRates(currency, defaultLocalCurrency, measurementDate),
            );
          } catch {
            // reported per security by the measurement
          }
        }),
      );

      const { measurements, errors: measurementErrors } = measureSecuritiesFairValue({
        inputs,
        measurementDate,
        rates,
      });
      for (const error of measurementErrors) {
        errors.add(error);
      }

      ledgerEntries.push(
        ...buildFairValueLedgerEntries({
          measurements,
          measurementDate,
          reversalDate,
          taxCategories: {
            adjustment: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT!,
            gain: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_GAIN!,
            loss: taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_LOSS!,
          },
          defaultLocalCurrency,
          ownerId: charge.owner_id,
          chargeId: charge.id,
        }),
      );
    }

    // generate ledger from misc expenses
    const miscExpensesEntries = await generateMiscExpensesLedger(charge, injector);
    for (const entry of miscExpensesEntries) {
      entry.ownerId = charge.owner_id;
      ledgerEntries.push(entry);
    }

    if (insertLedgerRecordsIfNotExists) {
      await storeInitialGeneratedRecords(charge.id, ledgerEntries, injector);
    }

    return {
      records: ledgerProtoToRecordsConverter(ledgerEntries),
      charge,
      balance: {
        isBalanced: true,
        unbalancedEntities: [],
        balanceSum: 0,
        financialEntities: [],
      },
      errors: Array.from(errors),
      missingSecuritiesTaxCategories,
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
