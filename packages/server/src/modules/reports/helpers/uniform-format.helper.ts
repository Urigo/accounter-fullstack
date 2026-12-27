import { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  Account,
  BusinessMetadata,
  CurrencyCode,
  JournalEntry,
} from '@accounter/shaam-uniform-format-generator';
import { Currency } from '../../../shared/enums.js';
import { addDaysToTimelessDate, dateToTimelessDateString } from '../../../shared/helpers/index.js';
import type {
  RawBusinessTransactionsSum,
  TimelessDateString,
} from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isCryptoCurrency } from '../../exchange-rates/helpers/exchange.helper.js';
import {
  closeProfitLossBalances,
  isProfitLossSortCode,
} from '../../financial-entities/helpers/business-transactions.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import type { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';

export async function businessForUniformFormat(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<BusinessMetadata> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const adminBusiness = await injector
    .get(AdminBusinessesProvider)
    .getAdminBusinessByIdLoader.load(ownerId);

  if (!adminBusiness) {
    throw new Error('Admin business not found');
  }

  if (!adminBusiness.vat_number) {
    throw new Error('Admin business has no VAT number');
  }

  return {
    businessId: adminBusiness.id,
    name: adminBusiness.name,
    taxId: adminBusiness.vat_number,
    reportingPeriod: {
      startDate: fromDate,
      endDate: toDate,
    },
  };
}

export async function journalEntriesForUniformFormat(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<JournalEntry[]> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const ledgerRecords = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByDates({ ownerId, fromDate, toDate });

  const entries: JournalEntry[] = [];

  for (const record of ledgerRecords) {
    const isCrypto = isCryptoCurrency(record.currency.toUpperCase() as Currency);
    const commonEntry: Omit<
      JournalEntry,
      | 'accountId'
      | 'amount'
      | 'counterAccountKey'
      | 'debitCreditIndicator'
      | 'foreignCurrencyAmount'
      | 'transactionLineNumber'
    > = {
      id: record.id,
      date: record.invoice_date,
      description: record.description ?? '',
      transactionNumber: Number(record.id.replace(/\D/g, '').slice(-10)),
      batchNumber: 1,
      // "transactionType": '',
      referenceDocument: record.reference1 ?? undefined,
      // "referenceDocumentType": '',
      referenceDocument2: undefined,
      // "referenceDocumentType2": '',
      valueDate: record.value_date,
      currencyCode: isCrypto ? 'ILS' : (record.currency as unknown as CurrencyCode),
      transactionAmount: Math.max(
        Math.abs(Number(record.credit_local_amount1)),
        Math.abs(Number(record.debit_local_amount1)),
      ),
      // "quantityField": '',
      matchingField1: record.charge_id,
      matchingField2: undefined,
      // "branchId": '',
      entryDate: dateToTimelessDateString(record.created_at),
      // "operatorUsername": '',
    };

    let lineNumber = 1;

    // for credit1
    if (record.credit_entity1 && Math.abs(Number(record.credit_local_amount1)) > 0) {
      entries.push({
        ...commonEntry,
        id: `c1-${commonEntry.id}`,
        accountId: record.credit_entity1,
        amount: Math.abs(Number(record.credit_local_amount1)),
        counterAccountKey: record.debit_entity1 ?? undefined,
        debitCreditIndicator: '2', // 2 for credit
        foreignCurrencyAmount:
          record.credit_foreign_amount1 && !isCrypto
            ? Math.abs(Number(record.credit_foreign_amount1))
            : undefined,
        transactionLineNumber: lineNumber,
      });

      lineNumber++;
    }

    // for credit2
    if (record.credit_entity2 && Math.abs(Number(record.credit_local_amount1)) > 0) {
      entries.push({
        ...commonEntry,
        id: `c2-${commonEntry.id}`,
        accountId: record.credit_entity2,
        amount: Math.abs(Number(record.credit_local_amount2)),
        counterAccountKey: record.debit_entity1 ?? undefined,
        debitCreditIndicator: '2', // 2 for credit
        foreignCurrencyAmount:
          record.credit_foreign_amount2 && !isCrypto
            ? Math.abs(Number(record.credit_foreign_amount2))
            : undefined,
        transactionLineNumber: lineNumber,
      });

      lineNumber++;
    }

    // for debit1
    if (record.debit_entity1 && Math.abs(Number(record.debit_local_amount1)) > 0) {
      entries.push({
        ...commonEntry,
        id: `d1-${commonEntry.id}`,
        accountId: record.debit_entity1,
        amount: Math.abs(Number(record.debit_local_amount1)),
        counterAccountKey: record.credit_entity1 ?? undefined,
        debitCreditIndicator: '1', // 1 for debit
        foreignCurrencyAmount:
          record.debit_foreign_amount1 && !isCrypto
            ? Math.abs(Number(record.debit_foreign_amount1))
            : undefined,
        transactionLineNumber: lineNumber,
      });

      lineNumber++;
    }

    // for debit2
    if (record.debit_entity2 && Math.abs(Number(record.debit_local_amount2)) > 0) {
      entries.push({
        ...commonEntry,
        id: `d2-${commonEntry.id}`,
        accountId: record.debit_entity2,
        amount: Math.abs(Number(record.debit_local_amount2)),
        counterAccountKey: record.credit_entity1 ?? undefined,
        debitCreditIndicator: '1', // 1 for debit
        foreignCurrencyAmount:
          record.debit_foreign_amount2 && !isCrypto
            ? Math.abs(Number(record.debit_foreign_amount2))
            : undefined,
        transactionLineNumber: lineNumber,
      });
    }
  }

  return entries;
}

/**
 * The ledger sums are credit minus debit. The uniform format writes an account's opening balance
 * (B110 fields 1414 and 1422) the other way round: a debit balance is positive and a credit balance
 * is negative. Zero stays a plain zero, never -0.
 */
export function toDebitPositiveBalance(creditMinusDebit: number): number {
  return creditMinusDebit === 0 ? 0 : -creditMinusDebit;
}

export async function accountsForUniformFormat(
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<Account[]> {
  const { injector } = context;

  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const { ownerId, defaultLocalCurrency } = adminContext;
  const retainedEarningsAccountId =
    adminContext.general.taxCategories.retainedEarningsTaxCategoryId;

  const financialEntitiesPromise = injector
    .get(FinancialEntitiesProvider)
    .getAllFinancialEntities();

  // get admin business info
  const adminBusinessPromise = injector
    .get(AdminBusinessesProvider)
    .getAdminBusinessByIdLoader.load(ownerId);

  const [financialEntities, adminBusiness, sortCodes] = await Promise.all([
    financialEntitiesPromise,
    adminBusinessPromise,
    injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ownerId),
  ]);

  if (!adminBusiness) {
    throw new Error('Admin business not found');
  }

  const financialEntitiesMap = new Map(financialEntities.map(entity => [entity.id, entity]));
  const isProfitLossAccount = (entityId: string) =>
    isProfitLossSortCode(financialEntitiesMap.get(entityId)?.sort_code);

  const sumLedgerRecords = async (dates: {
    fromDate?: TimelessDateString;
    toDate: TimelessDateString;
  }): Promise<RawBusinessTransactionsSum[]> => {
    const result = await businessTransactionsSumFromLedgerRecords(
      {},
      { filters: { ownerIds: [ownerId], ...dates, includeRevaluation: true } },
      context,
      info,
    );
    if (!('businessTransactionsSum' in result)) {
      throw new Error(`Failed to fetch opening balances: ${result.message}`);
    }
    return Promise.all(result.businessTransactionsSum);
  };

  const dayBeforePeriod = addDaysToTimelessDate(fromDate, -1);
  const firstDayOfYear = `${fromDate.slice(0, 4)}-01-01` as TimelessDateString;
  const [beforePeriod, yearBeforePeriod, period] = await Promise.all([
    sumLedgerRecords({ toDate: dayBeforePeriod }),
    // only for a period that starts after 1 January: the part of its year that came before it
    fromDate === firstDayOfYear
      ? Promise.resolve([])
      : sumLedgerRecords({ fromDate: firstDayOfYear, toDate: dayBeforePeriod }),
    sumLedgerRecords({ fromDate, toDate }),
  ]);

  // The rule of the trial balance and the yearly ledger: a balance-sheet account opens at its
  // balance from before the period, a profit and loss account opens at zero, and what the profit
  // and loss accounts accumulated before is one figure, the prior years' result.
  const closed = closeProfitLossBalances(
    beforePeriod.map(sum => [sum.businessId, sum[defaultLocalCurrency].total] as const),
    isProfitLossAccount,
  );
  let priorYearsResult = closed.priorYearsResult;

  // the sums an account's opening balance is read from, the foreign currency one included
  const openingSums = new Map<string, RawBusinessTransactionsSum>();
  for (const sum of beforePeriod) {
    if (closed.openingBalances.has(sum.businessId)) {
      openingSums.set(sum.businessId, sum);
    }
  }
  // A period that starts mid-year: a profit and loss account opens at what it accumulated since
  // 1 January, and only the years before that one are the prior years' result.
  for (const sum of yearBeforePeriod) {
    if (isProfitLossAccount(sum.businessId)) {
      openingSums.set(sum.businessId, sum);
      priorYearsResult -= sum[defaultLocalCurrency].total;
    }
  }

  const businessesBalance = new Map<
    string,
    {
      ILS: {
        opening: number;
        credit: number;
        debit: number;
      };
      foreign?: {
        currency: string;
        total: number;
      };
    }
  >();
  for (const [businessId, sum] of openingSums) {
    const opening = sum[defaultLocalCurrency].total;
    const foreign = Object.values(Currency)
      .filter(currency => currency !== defaultLocalCurrency && !isCryptoCurrency(currency))
      .map(currency => ({ currency, total: sum[currency].total }))
      .find(({ total }) => total !== 0);
    if (opening !== 0 || foreign) {
      businessesBalance.set(businessId, { ILS: { opening, credit: 0, debit: 0 }, foreign });
    }
  }

  // The prior years' result opens on the retained earnings account, so that the opening balances
  // of the file add up to zero. Under half an agora it is a rounding remainder, not a result.
  if (Math.abs(priorYearsResult) >= 0.005) {
    if (!retainedEarningsAccountId) {
      throw new Error(
        'The years before this period have a profit or loss, and no retained earnings account is set to carry it. Create a balance sheet tax category for retained earnings and choose it in the settings of the business',
      );
    }
    if (isProfitLossAccount(retainedEarningsAccountId)) {
      throw new Error(
        'The retained earnings account set for the business has a profit and loss sort code (800 to 999). Give it a balance sheet sort code',
      );
    }
    const existing = businessesBalance.get(retainedEarningsAccountId);
    if (existing) {
      existing.ILS.opening += priorYearsResult;
    } else {
      businessesBalance.set(retainedEarningsAccountId, {
        ILS: { opening: priorYearsResult, credit: 0, debit: 0 },
      });
    }
  }

  for (const sum of period) {
    const { credit, debit } = sum[defaultLocalCurrency];
    const existing = businessesBalance.get(sum.businessId);
    if (existing) {
      existing.ILS.credit += credit;
      existing.ILS.debit += debit;
    } else {
      businessesBalance.set(sum.businessId, { ILS: { opening: 0, credit, debit } });
    }
  }

  const businesses = await injector
    .get(BusinessesProvider)
    .getBusinessByIdLoader.loadMany(Array.from(businessesBalance.keys()));
  const businessesMap = new Map(
    (businesses.filter(b => b && !(b instanceof Error)) as IGetBusinessesByIdsResult[]).map(
      business => [business.id, business],
    ),
  );

  const sortCodesMap = new Map(sortCodes.map(code => [code.key, code.name ?? '']));

  const accounts: Account[] = [];
  for (const [businessId, balance] of Array.from(businessesBalance.entries())) {
    const financialEntity = financialEntitiesMap.get(businessId);
    if (!financialEntity) {
      throw new Error(`Financial entity not found for business ID: ${businessId}`);
    }
    if (!financialEntity.sort_code) {
      throw new Error(`Financial entity ${financialEntity.id} has no sort code`);
    }
    const sortCodeName = financialEntity.sort_code
      ? sortCodesMap.get(financialEntity.sort_code)
      : undefined;
    if (!sortCodeName) {
      throw new Error(`Sort code not found for business ID: ${businessId}`);
    }

    accounts.push({
      id: businessId,
      name: financialEntity.name,
      sortCode: {
        key: financialEntity.sort_code.toString(),
        name: sortCodeName,
      },
      address: {
        // street: businessesMap.get(businessId)?.address?.street,
        // houseNumber: businessesMap.get(businessId)?.address?.houseNumber,
        // city: businessesMap.get(businessId)?.address?.city,
        // zip: businessesMap.get(businessId)?.address?.zip,
        country: businessesMap.get(businessId)?.country === 'ISR' ? 'IL' : undefined,
      },
      // countryCode: businessesMap.get(businessId)?.countryCode,
      // parentAccountKey: businessesMap.get(businessId)?.parentAccountKey,
      vatId: businessesMap.get(businessId)?.vat_number ?? undefined,
      accountOpeningBalance: toDebitPositiveBalance(balance.ILS.opening),
      totalDebits: balance.ILS.debit || undefined,
      totalCredits: balance.ILS.credit || undefined,
      // accountingClassificationCode:
      //   businessesMap.get(businessId)?.accountingClassificationCode ?? '',
      // branchId: businessesMap.get(businessId)?.branchId ?? '',
      // TODO: an account with balances in several foreign currencies reports only one of them
      openingBalanceForeignCurrency:
        balance.foreign === undefined ? undefined : toDebitPositiveBalance(balance.foreign.total),
      foreignCurrencyCode: balance.foreign?.currency,
    });
  }

  return accounts;
}
