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

/** A journal line of the export, with the charge its ledger record belongs to */
export type UniformFormatJournalEntry = JournalEntry & { chargeId: string };

type LedgerRecord = Awaited<ReturnType<LedgerProvider['getLedgerRecordsByDates']>>[number];

/**
 * The journal lines (B100) of ledger records: one line for each of a record's four slots that
 * names an account and carries an amount.
 *
 * - The amount of a line (field 1368, and 1369 for the foreign currency) is the amount of its own
 *   slot, so the lines of a record that splits a side between two accounts add up to the other
 *   side, and the lines of an account add up to its totals (B110 fields 1415 and 1416).
 * - A slot with an amount and no account is not a line. A record may hold one side only: the
 *   ledger of a charge balances as a whole, not record by record.
 * - The side is field 1366, and the amount keeps its sign: by the instructions (2.4 יא) a negative
 *   amount reduces the total of its side, which is how the account totals count it too.
 * - The counter account is the first account of the other side.
 */
export function journalEntriesFromLedgerRecords(
  ledgerRecords: readonly LedgerRecord[],
): UniformFormatJournalEntry[] {
  const entries: UniformFormatJournalEntry[] = [];

  for (const record of ledgerRecords) {
    const isCrypto = isCryptoCurrency(record.currency.toUpperCase() as Currency);
    const firstCreditAccount = record.credit_entity1 ?? record.credit_entity2 ?? undefined;
    const firstDebitAccount = record.debit_entity1 ?? record.debit_entity2 ?? undefined;

    const slots = [
      {
        key: 'c1',
        isCredit: true,
        accountId: record.credit_entity1,
        localAmount: record.credit_local_amount1,
        foreignAmount: record.credit_foreign_amount1,
      },
      {
        key: 'c2',
        isCredit: true,
        accountId: record.credit_entity2,
        localAmount: record.credit_local_amount2,
        foreignAmount: record.credit_foreign_amount2,
      },
      {
        key: 'd1',
        isCredit: false,
        accountId: record.debit_entity1,
        localAmount: record.debit_local_amount1,
        foreignAmount: record.debit_foreign_amount1,
      },
      {
        key: 'd2',
        isCredit: false,
        accountId: record.debit_entity2,
        localAmount: record.debit_local_amount2,
        foreignAmount: record.debit_foreign_amount2,
      },
    ];

    let lineNumber = 1;
    for (const slot of slots) {
      const amount = Number(slot.localAmount ?? 0);
      if (!slot.accountId || amount === 0) {
        continue;
      }
      const foreignAmount = Number(slot.foreignAmount ?? 0);

      entries.push({
        id: `${slot.key}-${record.id}`,
        chargeId: record.charge_id,
        date: record.invoice_date,
        description: record.description ?? '',
        transactionNumber: Number(record.id.replace(/\D/g, '').slice(-10)),
        transactionLineNumber: lineNumber,
        batchNumber: 1,
        referenceDocument: record.reference1 ?? undefined,
        referenceDocument2: undefined,
        valueDate: record.value_date,
        accountId: slot.accountId,
        counterAccountKey: slot.isCredit ? firstDebitAccount : firstCreditAccount,
        debitCreditIndicator: slot.isCredit ? '2' : '1',
        currencyCode: isCrypto ? 'ILS' : (record.currency as unknown as CurrencyCode),
        amount,
        foreignCurrencyAmount: foreignAmount !== 0 && !isCrypto ? foreignAmount : undefined,
        matchingField1: record.charge_id,
        matchingField2: undefined,
        entryDate: dateToTimelessDateString(record.created_at),
      });
      lineNumber++;
    }
  }

  return entries;
}

export async function journalEntriesForUniformFormat(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<UniformFormatJournalEntry[]> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  // The cut is by invoice date (field 1362), the date the books are kept by. The account records
  // (accountsForUniformFormat) cut by the same date, so the journal lines add up to the account
  // totals and both agree with the trial balance. The value date (field 1363) takes no part in
  // it: a record invoiced in the period and paid after it is in, one invoiced before the period
  // and paid in it is out.
  const ledgerRecords = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByDates({ ownerId, fromDate, toDate });

  return journalEntriesFromLedgerRecords(ledgerRecords);
}

const MAX_LISTED_TIE_PROBLEMS = 20;
// Ledger amounts are not rounded to agorot, and the two sums of a comparison add them up in a
// different order. Under half an agora they are the same sum.
const differ = (a: number, b: number) => Math.abs(a - b) >= 0.005;
const money = (amount: number) => (Math.round(amount * 100) / 100 || 0).toFixed(2);

/**
 * What stops the journal lines (B100) and the account records (B110) of an export from agreeing,
 * one sentence for each. Empty when the file ties.
 *
 * - The debit lines of the period and its credit lines add up to different sums. The charges
 *   whose own lines in the period do not balance follow, as the places to look. A charge like
 *   that is not a problem when the lines of the period balance: the ledger of a charge may span
 *   two periods.
 * - The lines of an account do not add up to its totals of the period (fields 1415 and 1416), or
 *   an account has lines and no account record.
 */
export function uniformFormatTieProblems(
  journalEntries: readonly UniformFormatJournalEntry[],
  accounts: readonly Account[],
): string[] {
  const problems: string[] = [];

  const file = { debit: 0, credit: 0 };
  const charges = new Map<string, { debit: number; credit: number }>();
  const lineTotals = new Map<string, { debit: number; credit: number }>();
  for (const entry of journalEntries) {
    const side = entry.debitCreditIndicator === '2' ? 'credit' : 'debit';
    file[side] += entry.amount;

    const charge = charges.get(entry.chargeId) ?? { debit: 0, credit: 0 };
    charge[side] += entry.amount;
    charges.set(entry.chargeId, charge);

    const totals = lineTotals.get(entry.accountId) ?? { debit: 0, credit: 0 };
    totals[side] += entry.amount;
    lineTotals.set(entry.accountId, totals);
  }

  if (differ(file.debit, file.credit)) {
    problems.push(
      `The journal lines of the period do not balance: debit ${money(file.debit)}, credit ${money(file.credit)}`,
    );
    for (const [chargeId, charge] of charges) {
      if (differ(charge.debit, charge.credit)) {
        problems.push(
          `Charge ${chargeId} (/charges/${chargeId}): its lines in the period add up to debit ${money(charge.debit)}, credit ${money(charge.credit)}`,
        );
      }
    }
  }

  const accountsById = new Map(accounts.map(account => [account.id, account]));
  for (const accountId of new Set([...accountsById.keys(), ...lineTotals.keys()])) {
    const account = accountsById.get(accountId);
    const lines = lineTotals.get(accountId) ?? { debit: 0, credit: 0 };
    if (!account) {
      problems.push(
        `Account ${accountId} has journal lines (debit ${money(lines.debit)}, credit ${money(lines.credit)}) and no account record`,
      );
      continue;
    }
    const totalDebit = account.totalDebits ?? 0;
    const totalCredit = account.totalCredits ?? 0;
    if (differ(lines.debit, totalDebit) || differ(lines.credit, totalCredit)) {
      problems.push(
        `Account "${account.name ?? ''}" (${accountId}): its journal lines add up to debit ${money(lines.debit)}, credit ${money(lines.credit)}, and its totals for the period are debit ${money(totalDebit)}, credit ${money(totalCredit)}`,
      );
    }
  }

  return problems;
}

/**
 * Refuses an export whose journal lines and account records do not agree: such a file fails the
 * comparison of its movements with its trial balance. The message lists what does not agree, up to
 * {@link MAX_LISTED_TIE_PROBLEMS} items, and says how many there are.
 */
export function assertUniformFormatTies(
  journalEntries: readonly UniformFormatJournalEntry[],
  accounts: readonly Account[],
): void {
  const problems = uniformFormatTieProblems(journalEntries, accounts);
  if (problems.length === 0) {
    return;
  }
  const listed = problems.slice(0, MAX_LISTED_TIE_PROBLEMS);
  const more = problems.length - listed.length;
  throw new Error(
    `The uniform format files were not produced, because the journal lines do not agree with the accounts (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}). Fix the ledger of the charges and the accounts listed and try again. ${listed.join('. ')}${more > 0 ? `. And ${more} more` : ''}`,
  );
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
