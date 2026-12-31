import type { AdminContextTaxCategoryRole } from '../../../../../__generated__/types.js';
import { EMPTY_UUID } from '../../../../../shared/constants.js';
import {
  currentTenantYear,
  endOfTimelessYear,
  getTimelessDateYear,
  startOfTimelessYear,
} from '../../../../../shared/helpers/index.js';
import type { LedgerProto } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { computeDonationsTaxCredit } from '../../../../corporate-taxes/helpers/donations-tax-credit.helper.js';
import { ClassificationHistoryProvider } from '../../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import {
  decorateLedgerRecords,
  type DecoratedLedgerRecord,
} from '../../../../reports/helpers/profit-and-loss.helper.js';
import {
  calculateYearTax,
  computeDeferredTax,
  FOREIGN_TAX_CREDIT_REFERENCE,
  totalTaxableIncome,
  type DeferredTaxByBasket,
  type TaxBasketKey,
} from '../../../../reports/helpers/tax.helper.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import { yearEndRecordDescription } from '../../../helpers/year-end-estimate.helper.js';
import {
  DEFAULT_LEDGER_RECORDS_LIMIT,
  LedgerProvider,
} from '../../../providers/ledger.provider.js';
import type { LedgerGenerator } from '../../../types.js';

/**
 * The reference a deferred tax record carries for the basket whose loss it stands for. The
 * opening asset is read by it, so a carried loss lowers the tax of its own basket only. A record
 * with no such reference is the `ALL` asset: booked in a year with one rate, or before baskets
 * were kept apart.
 */
export const DEFERRED_TAX_BASKET_REFERENCES = {
  PREFERRED_RATE: 'deferred-tax:preferred-rate',
  REGULAR_RATE: 'deferred-tax:regular-rate',
  CAPITAL: 'deferred-tax:capital-loss',
} as const satisfies Partial<Record<TaxBasketKey, string>>;

const DEFERRED_TAX_BASKET_LABELS: Record<TaxBasketKey, string> = {
  ALL: '',
  PREFERRED_RATE: ' (preferred rate income)',
  REGULAR_RATE: ' (regular rate income)',
  CAPITAL: ' (capital loss, against capital gains only)',
};

const DEFERRED_TAX_BASKET_BY_REFERENCE = new Map<string, TaxBasketKey>(
  Object.entries(DEFERRED_TAX_BASKET_REFERENCES).map(([basket, reference]) => [
    reference,
    basket as TaxBasketKey,
  ]),
);

const deferredTaxBasketOf = (reference: string | null | undefined): TaxBasketKey =>
  (reference && DEFERRED_TAX_BASKET_BY_REFERENCE.get(reference)) || 'ALL';

const deferredTaxEntries = (amounts: DeferredTaxByBasket) =>
  (Object.entries(amounts) as [TaxBasketKey, number][]).filter(([, amount]) => amount > 0);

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
  // to the cent, so that a fully used asset nets to zero rather than to floating-point residue
  return Math.round(balance * 100) / 100;
}

export const generateLedgerRecordsForTaxExpenses: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  try {
    // The tax of a year is that of the charge's business, with its own settings: the session's
    // active business may be another one in the read scope.
    const adminContext = await injector
      .get(AdminContextProvider)
      .adminContextByOwnerIdLoader.load(charge.owner_id);
    if (!adminContext) {
      return {
        __typename: 'CommonError',
        message: `Business ${charge.owner_id} of the tax expenses charge has no admin context`,
      };
    }
    const {
      defaultLocalCurrency,
      authorities: {
        taxBusinessId,
        taxExpensesTaxCategoryId,
        deferredTaxAssetTaxCategoryId,
        deferredTaxExpensesTaxCategoryId,
      },
    } = adminContext;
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
      ownerId: charge.owner_id,
    });

    const financialEntities = await injector
      .get(FinancialEntitiesProvider)
      .getAllFinancialEntities();

    const financialEntitiesDict = new Map(financialEntities.map(entity => [entity.id, entity]));
    const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();

    const decoratedLedgerByYear = new Map<number, DecoratedLedgerRecord[]>();
    for (let ledgerYear = fromYear; ledgerYear <= year; ledgerYear++) {
      decoratedLedgerByYear.set(ledgerYear, []);
    }

    ledgerRecords.map(record => {
      const year = getTimelessDateYear(record.invoice_date);
      // with the sort codes the entities had in the record's tax year
      const [decoratedRecord] = decorateLedgerRecords(
        [record],
        classificationTimeline.entitiesByIdAt(financialEntitiesDict, year),
      );
      decoratedLedgerByYear.get(year)?.push(decoratedRecord);
    });

    const {
      taxBaskets,
      foreignTaxCreditByTaxCategory = [],
      foreignTaxCreditWarnings = [],
      foreignTaxCreditNotes = [],
      donations,
      donationsTaxCredit: reportedDonationsTaxCredit,
      specialTaxRate: corporateTaxRate,
    } = await calculateYearTax(injector, year, decoratedLedgerByYear, undefined, adminContext);

    const errors = new Set<string>();
    // about the foreign tax credit this charge books, and the withheld tax it leaves where it is
    const warnings = [...foreignTaxCreditWarnings, ...foreignTaxCreditNotes];
    // the settings to configure, for the charge's error section to offer setting them
    const missingAdminContextTaxCategories = new Set<AdminContextTaxCategoryRole>();
    const ledgerEntries: LedgerProto[] = [];
    const yearEnd = endOfTimelessYear(year);

    // Deferred tax expenses must share the sort code of the tax expenses. On any other sort code it
    // would count in the profit before tax, which the tax of the year is computed from.
    const taxExpensesSortCode = financialEntitiesDict.get(taxExpensesTaxCategoryId)?.sort_code;
    const deferredTaxExpensesSortCode = deferredTaxExpensesTaxCategoryId
      ? financialEntitiesDict.get(deferredTaxExpensesTaxCategoryId)?.sort_code
      : undefined;
    const deferredTaxExpensesMisplaced =
      !!deferredTaxExpensesTaxCategoryId && deferredTaxExpensesSortCode !== taxExpensesSortCode;
    if (deferredTaxExpensesMisplaced) {
      missingAdminContextTaxCategories.add('DEFERRED_TAX_EXPENSES');
      errors.add(
        `The deferredTaxExpensesTaxCategory of the admin context is on sort code ${deferredTaxExpensesSortCode ?? '(none)'}, not on ${taxExpensesSortCode ?? '(none)'} as the tax expenses are: no deferred tax is booked until it is`,
      );
    }
    const deferredTaxAccounts =
      deferredTaxAssetTaxCategoryId &&
      deferredTaxExpensesTaxCategoryId &&
      !deferredTaxExpensesMisplaced
        ? { asset: deferredTaxAssetTaxCategoryId, expenses: deferredTaxExpensesTaxCategoryId }
        : null;

    // The deferred tax asset carried in from earlier loss years, which a profitable year uses up,
    // by the basket each record is booked for. It is read as the ledger stands: the earlier years'
    // tax charges are generated first.
    let openingDeferredTaxAsset: DeferredTaxByBasket = {};
    if (taxBaskets.some(({ tax }) => tax > 0) && deferredTaxAssetTaxCategoryId) {
      const assetRecords = await injector.get(LedgerProvider).getLedgerRecordsByFilters({
        ownerIds: [charge.owner_id],
        financialEntityIds: [deferredTaxAssetTaxCategoryId],
        toInvoiceDate: endOfTimelessYear(year - 1),
        limit: DEFAULT_LEDGER_RECORDS_LIMIT,
      });
      if (assetRecords.length >= DEFAULT_LEDGER_RECORDS_LIMIT) {
        throw new Error(
          `The deferred tax asset has ${DEFAULT_LEDGER_RECORDS_LIMIT} or more ledger records before ${year}: its balance cannot be read whole`,
        );
      }
      const recordsByBasket = Map.groupBy(assetRecords, record =>
        deferredTaxBasketOf(record.reference1),
      );
      for (const [basket, records] of recordsByBasket) {
        openingDeferredTaxAsset[basket] = sumEntityDebitBalance(
          records,
          deferredTaxAssetTaxCategoryId,
        );
      }
      // the asset this year's tax can use: of its own baskets, and the `ALL` asset
      const usable = computeDeferredTax({ taxBaskets, openingDeferredTaxAsset });
      if (deferredTaxEntries(usable.deferredTaxAssetUtilized).length > 0 && !deferredTaxAccounts) {
        // without the expenses side, the asset cannot be used: book the whole tax as current tax
        if (!deferredTaxExpensesMisplaced) {
          missingAdminContextTaxCategories.add('DEFERRED_TAX_EXPENSES');
          errors.add(
            `${year} can use a deferred tax asset carried from a loss year: set deferredTaxExpensesTaxCategory in the admin context to book it`,
          );
        }
        openingDeferredTaxAsset = {};
      }
    }

    // Current tax is never negative: a basket in a loss creates a deferred tax asset instead, and
    // a later profitable year of that basket uses it up, lowering the current tax by the amount
    // used. When the two rates differ, one year can book both: the tax of the basket with a
    // profit, and the asset of the basket in a loss
    const {
      currentTaxExpense: taxBeforeCredits,
      deferredTaxAssetCreated,
      deferredTaxAssetUtilized,
      incomeOffsetByLosses,
    } = computeDeferredTax({ taxBaskets, openingDeferredTaxAsset });

    // Foreign tax withheld on the year's income pays a part of its tax. It is never more than the
    // current tax: a tax that a carried loss covers is not there to credit
    let foreignTaxCreditRoom = Math.round(taxBeforeCredits * 100) / 100;
    const foreignTaxCredits: typeof foreignTaxCreditByTaxCategory = [];
    for (const { taxCategoryId, amount: credit } of foreignTaxCreditByTaxCategory) {
      const amount = Math.round(Math.min(credit, foreignTaxCreditRoom) * 100) / 100;
      if (amount > 0) {
        foreignTaxCreditRoom -= amount;
        foreignTaxCredits.push({ taxCategoryId, amount });
      }
    }

    // The credit for donations lowers the tax itself, so the tax is booked after it. It is computed
    // here again, as a carried loss leaves less income for its ceiling and less tax to credit than
    // the tax report shows. The `TODO(section 46)` assumptions in `calculateTaxAmounts` hold here too
    const donationsTaxCredit = computeDonationsTaxCredit({
      year,
      donations: donations.amount,
      taxableIncome: totalTaxableIncome(taxBaskets) - incomeOffsetByLosses,
      taxDue: foreignTaxCreditRoom,
      corporateTaxRate,
    });
    if (donationsTaxCredit.amountsMissing) {
      for (const warning of donationsTaxCredit.warnings) {
        errors.add(warning);
      }
    }
    // a warning and not an error: the charge is right, and an error would stop locking the ledger
    if (reportedDonationsTaxCredit.credit - donationsTaxCredit.credit >= 0.01) {
      warnings.push(
        `The tax report of ${year} shows a tax credit of ${reportedDonationsTaxCredit.credit} for donations, and ${donationsTaxCredit.credit} of it is booked: a loss carried from earlier years is used first, and leaves less income and tax to credit`,
      );
    }
    const currentTaxExpense =
      donationsTaxCredit.credit > 0
        ? Math.round((taxBeforeCredits - donationsTaxCredit.credit) * 100) / 100
        : taxBeforeCredits;

    const yearEndEntry = (
      entry: Pick<
        LedgerProto,
        | 'creditAccountID1'
        | 'debitAccountID1'
        | 'localCurrencyCreditAmount1'
        | 'localCurrencyDebitAmount1'
        | 'description'
        | 'isCreditorCounterparty'
        | 'reference'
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
      description: yearEndRecordDescription(entry.description ?? '', yearEnd),
    });
    const basketReference = (basket: TaxBasketKey) =>
      basket === 'ALL' ? undefined : DEFERRED_TAX_BASKET_REFERENCES[basket];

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

    // the foreign tax credit is moved from the withholding tax category to the tax authority,
    // which is then owed the tax less the credit
    for (const { taxCategoryId, amount } of foreignTaxCredits) {
      ledgerEntries.push(
        yearEndEntry({
          isCreditorCounterparty: false,
          debitAccountID1: taxBusinessId,
          creditAccountID1: taxCategoryId,
          localCurrencyDebitAmount1: amount,
          localCurrencyCreditAmount1: amount,
          description: `Foreign tax credit for ${year}`,
          reference: FOREIGN_TAX_CREDIT_REFERENCE,
        }),
      );
    }

    const created = deferredTaxEntries(deferredTaxAssetCreated);
    if (created.length > 0) {
      if (deferredTaxAccounts) {
        for (const [basket, amount] of created) {
          ledgerEntries.push(
            yearEndEntry({
              isCreditorCounterparty: false,
              debitAccountID1: deferredTaxAccounts.asset,
              creditAccountID1: deferredTaxAccounts.expenses,
              localCurrencyDebitAmount1: amount,
              localCurrencyCreditAmount1: amount,
              description: `Deferred tax asset for ${year} tax loss${DEFERRED_TAX_BASKET_LABELS[basket]}`,
              reference: basketReference(basket),
            }),
          );
        }
      } else if (!deferredTaxExpensesMisplaced) {
        const unset: string[] = [];
        if (!deferredTaxAssetTaxCategoryId) {
          missingAdminContextTaxCategories.add('DEFERRED_TAX_ASSET');
          unset.push('deferredTaxAssetTaxCategory');
        }
        if (!deferredTaxExpensesTaxCategoryId) {
          missingAdminContextTaxCategories.add('DEFERRED_TAX_EXPENSES');
          unset.push('deferredTaxExpensesTaxCategory');
        }
        errors.add(
          `${year} is a tax loss year: set ${unset.join(' and ')} in the admin context to book its deferred tax asset`,
        );
      }
    }

    // only when both categories are usable: otherwise the opening balance was left empty above
    if (deferredTaxAccounts) {
      for (const [basket, amount] of deferredTaxEntries(deferredTaxAssetUtilized)) {
        ledgerEntries.push(
          yearEndEntry({
            isCreditorCounterparty: true,
            debitAccountID1: deferredTaxAccounts.expenses,
            creditAccountID1: deferredTaxAccounts.asset,
            localCurrencyDebitAmount1: amount,
            localCurrencyCreditAmount1: amount,
            description: `Deferred tax asset utilized in ${year}${DEFERRED_TAX_BASKET_LABELS[basket]}`,
            reference: basketReference(basket),
          }),
        );
      }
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
      warnings,
      missingAdminContextTaxCategories: Array.from(missingAdminContextTaxCategories),
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
