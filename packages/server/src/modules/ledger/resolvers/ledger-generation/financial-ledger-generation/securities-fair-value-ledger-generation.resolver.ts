import type { LedgerProto, LedgerRecordsProto } from '../../../../../shared/types/index.js';
import { securitiesTaxCategoryLabel } from '../../../../admin-context/helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import {
  loadFairValueRates,
  loadSecuritiesFairValueInputs,
} from '../../../helpers/securities-fair-value-inputs.helper.js';
import {
  buildFairValueLedgerEntries,
  fairValueDates,
  fairValueYearOfDescription,
  measureSecuritiesFairValue,
  missingFairValueTaxCategories,
} from '../../../helpers/securities-fair-value-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import type { LedgerGenerator } from '../../../types.js';

/**
 * The year-end fair value charge of Marketable securities (שערוך שווי הוגן): each Marketable
 * security held on 31/12 is measured at its 31/12 price, entered on the year-end prices screen or
 * else the bank's market price on or before 31/12, else the market-data provider's (EODHD's)
 * close of the last trading day on or before 31/12, against the FIFO cost of the units held, and the difference is booked to the fair value adjustment and an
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
    const missingSecuritiesTaxCategories = missingFairValueTaxCategories(taxCategories);
    for (const key of missingSecuritiesTaxCategories) {
      errors.add(
        `Missing securities tax category "${securitiesTaxCategoryLabel(key)}" — set it from the charge's ledger errors to book the securities fair value`,
      );
    }

    const ledgerEntries: LedgerProto[] = [];
    let missingSecurityPrices: LedgerRecordsProto['missingSecurityPrices'];

    if (missingSecuritiesTaxCategories.length === 0) {
      const inputs = await loadSecuritiesFairValueInputs(
        injector,
        charge.owner_id,
        measurementDate,
      );
      const rates = await loadFairValueRates(
        injector,
        inputs,
        measurementDate,
        defaultLocalCurrency,
      );

      const {
        measurements,
        errors: measurementErrors,
        missingPriceCount,
      } = measureSecuritiesFairValue({
        inputs,
        measurementDate,
        rates,
      });
      if (missingPriceCount > 0) {
        missingSecurityPrices = { year, count: missingPriceCount };
      }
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
      missingSecurityPrices,
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
