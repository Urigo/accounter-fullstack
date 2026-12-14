import { EMPTY_UUID } from '../../../../../shared/constants.js';
import {
  currentTenantYear,
  endOfTimelessYear,
  getTimelessDateYear,
  startOfTimelessYear,
} from '../../../../../shared/helpers/index.js';
import type { LedgerProto } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import {
  decorateLedgerRecords,
  getProfitLossReportAmounts,
  type DecoratedLedgerRecord,
} from '../../../../reports/helpers/profit-and-loss.helper.js';
import {
  calculateCumulativeRnDExpenses,
  calculateTaxAmounts,
  computeDeferredTax,
} from '../../../../reports/helpers/tax.helper.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import { LedgerProvider } from '../../../providers/ledger.provider.js';
import type { LedgerGenerator } from '../../../types.js';

type LedgerRecordSides = {
  debit_entity1: string | null;
  debit_local_amount1: string | null;
  debit_entity2: string | null;
  debit_local_amount2: string | null;
  credit_entity1: string | null;
  credit_local_amount1: string | null;
  credit_entity2: string | null;
  credit_local_amount2: string | null;
};

/** What the records net to on an entity in local currency, debits positive */
export function sumEntityDebitBalance(records: readonly LedgerRecordSides[], entityId: string) {
  let balance = 0;
  for (const record of records) {
    if (record.debit_entity1 === entityId) balance += Number(record.debit_local_amount1 ?? 0);
    if (record.debit_entity2 === entityId) balance += Number(record.debit_local_amount2 ?? 0);
    if (record.credit_entity1 === entityId) balance -= Number(record.credit_local_amount1 ?? 0);
    if (record.credit_entity2 === entityId) balance -= Number(record.credit_local_amount2 ?? 0);
  }
  return balance;
}

export const generateLedgerRecordsForTaxExpenses: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  try {
    const {
      defaultLocalCurrency,
      authorities: {
        taxBusinessId,
        taxExpensesTaxCategoryId,
        deferredTaxAssetTaxCategoryId,
        deferredTaxExpensesTaxCategoryId,
      },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    if (!charge.user_description) {
      return {
        __typename: 'CommonError',
        message: `Tax expenses charge must include user description with designated year`,
      };
    }

    // get revaluation date - search for "yyyy-mm-dd" in description
    const dateRegex = /\b(\d{4})\b/;
    const matches = charge.user_description.match(dateRegex);
    if (!matches?.length) {
      return {
        __typename: 'CommonError',
        message: `Tax expenses charge description must include full year`,
      };
    }

    const stringYear = matches[0];
    const year = Number(stringYear);
    if (Number.isNaN(year) || year < 2000 || year > currentTenantYear()) {
      return {
        __typename: 'CommonError',
        message: `Tax expenses charge description must include valid year (2000 - current year)`,
      };
    }

    const fromYear = year - 2;
    const ledgerRecords = await injector.get(LedgerProvider).getLedgerRecordsByDates({
      fromDate: startOfTimelessYear(fromYear),
      toDate: endOfTimelessYear(year),
    });

    const financialEntities = await injector
      .get(FinancialEntitiesProvider)
      .getAllFinancialEntities();

    const financialEntitiesDict = new Map(financialEntities.map(entity => [entity.id, entity]));

    const decoratedLedgerByYear = new Map<number, DecoratedLedgerRecord[]>();
    for (let ledgerYear = fromYear; ledgerYear <= year; ledgerYear++) {
      decoratedLedgerByYear.set(ledgerYear, []);
    }

    ledgerRecords.map(record => {
      const year = getTimelessDateYear(record.invoice_date);
      const [decoratedRecord] = decorateLedgerRecords([record], financialEntitiesDict);
      decoratedLedgerByYear.get(year)?.push(decoratedRecord);
    });

    const profitLossByYear = new Map<number, ReturnType<typeof getProfitLossReportAmounts>>();

    function getProfitLossReportAmountsByYear(year: number) {
      let amounts = profitLossByYear.get(year);
      if (!amounts) {
        const decoratedLedgerRecords = decoratedLedgerByYear.get(year) ?? [];
        amounts = getProfitLossReportAmounts(decoratedLedgerRecords);
        profitLossByYear.set(year, amounts);
      }
      return amounts;
    }

    const cumulativeResearchAndDevelopmentExpensesAmount = calculateCumulativeRnDExpenses(
      year,
      decoratedLedgerByYear,
      profitLossByYear,
    );

    const taxableCumulativeResearchAndDevelopmentExpensesAmount =
      cumulativeResearchAndDevelopmentExpensesAmount / 3;

    const { researchAndDevelopmentExpenses, profitBeforeTax } =
      getProfitLossReportAmountsByYear(year);

    const { annualTaxExpenseAmount } = await calculateTaxAmounts(
      injector,
      year,
      decoratedLedgerByYear.get(year) ?? [],
      researchAndDevelopmentExpenses.amount * -1,
      taxableCumulativeResearchAndDevelopmentExpensesAmount,
      profitBeforeTax.amount,
    );

    const errors = new Set<string>();
    const ledgerEntries: LedgerProto[] = [];
    const yearEnd = endOfTimelessYear(year);

    // The deferred tax asset carried in from earlier loss years, which a profitable year uses up
    let openingDeferredTaxAsset = 0;
    if (annualTaxExpenseAmount > 0 && deferredTaxAssetTaxCategoryId) {
      const assetRecords = await injector.get(LedgerProvider).getLedgerRecordsByFilters({
        financialEntityIds: [deferredTaxAssetTaxCategoryId],
        toInvoiceDate: endOfTimelessYear(year - 1),
      });
      openingDeferredTaxAsset = sumEntityDebitBalance(assetRecords, deferredTaxAssetTaxCategoryId);
      if (openingDeferredTaxAsset > 0 && !deferredTaxExpensesTaxCategoryId) {
        // without the expenses side, the asset cannot be used: book the whole tax as current tax
        errors.add(
          `${year} can use a deferred tax asset carried from a loss year: set deferredTaxExpensesTaxCategory in the admin context to book it`,
        );
        openingDeferredTaxAsset = 0;
      }
    }

    // Current tax is never negative: a loss year creates a deferred tax asset instead, and a later
    // profitable year uses it up, lowering the current tax by the amount used
    const { currentTaxExpense, deferredTaxAssetCreated, deferredTaxAssetUtilized } =
      computeDeferredTax({ annualTaxExpenseAmount, openingDeferredTaxAsset });

    const yearEndEntry = (
      entry: Pick<
        LedgerProto,
        | 'creditAccountID1'
        | 'debitAccountID1'
        | 'localCurrencyCreditAmount1'
        | 'localCurrencyDebitAmount1'
        | 'description'
        | 'isCreditorCounterparty'
      >,
    ): LedgerProto => ({
      id: EMPTY_UUID,
      invoiceDate: yearEnd,
      valueDate: yearEnd,
      currency: defaultLocalCurrency,
      ownerId: charge.owner_id,
      chargeId: charge.id,
      currencyRate: 1,
      ...entry,
    });

    if (currentTaxExpense > 0) {
      ledgerEntries.push(
        yearEndEntry({
          isCreditorCounterparty: true,
          creditAccountID1: taxBusinessId,
          debitAccountID1: taxExpensesTaxCategoryId,
          localCurrencyCreditAmount1: currentTaxExpense,
          localCurrencyDebitAmount1: currentTaxExpense,
          description: `Tax expenses for ${year}`,
        }),
      );
    }

    if (deferredTaxAssetCreated > 0) {
      if (deferredTaxAssetTaxCategoryId && deferredTaxExpensesTaxCategoryId) {
        ledgerEntries.push(
          yearEndEntry({
            isCreditorCounterparty: false,
            debitAccountID1: deferredTaxAssetTaxCategoryId,
            creditAccountID1: deferredTaxExpensesTaxCategoryId,
            localCurrencyDebitAmount1: deferredTaxAssetCreated,
            localCurrencyCreditAmount1: deferredTaxAssetCreated,
            description: `Deferred tax asset for ${year} tax loss`,
          }),
        );
      } else {
        errors.add(
          `${year} is a tax loss year: set deferredTaxAssetTaxCategory and deferredTaxExpensesTaxCategory in the admin context to book its deferred tax asset`,
        );
      }
    }

    // only when both categories are set: otherwise the opening balance was left at zero above
    if (
      deferredTaxAssetUtilized > 0 &&
      deferredTaxAssetTaxCategoryId &&
      deferredTaxExpensesTaxCategoryId
    ) {
      ledgerEntries.push(
        yearEndEntry({
          isCreditorCounterparty: true,
          debitAccountID1: deferredTaxExpensesTaxCategoryId,
          creditAccountID1: deferredTaxAssetTaxCategoryId,
          localCurrencyDebitAmount1: deferredTaxAssetUtilized,
          localCurrencyCreditAmount1: deferredTaxAssetUtilized,
          description: `Deferred tax asset utilized in ${year}`,
        }),
      );
    }

    // generate ledger from misc expenses
    await generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        ledgerEntries.push(entry);
      });
    });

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
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
