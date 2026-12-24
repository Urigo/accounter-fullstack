import type { LedgerProto, LedgerRecordsProto } from '../../../../../shared/types/index.js';
import { securitiesTaxCategoryLabel } from '../../../../admin-context/helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { buildSecuritiesFairValueLedger } from '../../../helpers/securities-fair-value-inputs.helper.js';
import { fairValueYearOfDescription } from '../../../helpers/securities-fair-value-ledger.helper.js';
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
    const {
      defaultLocalCurrency,
      foreignSecurities: { taxCategories },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

    const {
      ledgerEntries: fairValueEntries,
      errors: measurementErrors,
      missingTaxCategories: missingSecuritiesTaxCategories,
      missingPrices,
    } = await buildSecuritiesFairValueLedger(injector, {
      ownerId: charge.owner_id,
      chargeId: charge.id,
      year,
      defaultLocalCurrency,
      taxCategories,
    });

    const errors = new Set<string>();
    for (const key of missingSecuritiesTaxCategories) {
      errors.add(
        `Missing securities tax category "${securitiesTaxCategoryLabel(key)}" — set it from the charge's ledger errors to book the securities fair value`,
      );
    }
    for (const error of measurementErrors) {
      errors.add(error);
    }
    const missingSecurityPrices: LedgerRecordsProto['missingSecurityPrices'] =
      missingPrices.length > 0 ? { year, count: missingPrices.length } : undefined;

    const ledgerEntries: LedgerProto[] = [...fairValueEntries];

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
