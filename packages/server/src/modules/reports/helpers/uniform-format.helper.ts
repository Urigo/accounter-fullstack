import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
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
  accountOpeningBalance,
  closeProfitLossBalances,
  isProfitLossSortCode,
  reportYearOfPeriod,
} from '../../financial-entities/helpers/business-transactions.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import type { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';

/**
 * The nine digits of an Israeli tax number that may be stored with spaces or dashes between them,
 * or null when it is anything else. No other mark is dropped: `12345678.0` is not `123456780`.
 */
function nineDigitTaxNumber(stored: string): string | null {
  const digits = stored.replace(/[\s\p{Pd}]/gu, '');
  return /^\d{9}$/.test(digits) ? digits : null;
}

/**
 * The business the files are of. What is missing of its details is listed in `problems`, and stands
 * as an empty text in `business`: a file is not to be produced from it then.
 */
export async function businessForUniformFormat(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<{ business: BusinessMetadata; problems: string[] }> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const adminBusiness = await injector
    .get(AdminBusinessesProvider)
    .getAdminBusinessByIdLoader.load(ownerId);

  if (!adminBusiness) {
    throw new GraphQLError('Admin business not found');
  }

  const problems: string[] = [];
  const stored = adminBusiness.vat_number;
  // up to nine digits go as they are: the files pad them with zeros
  const taxId = stored && !/^\d{1,9}$/.test(stored) ? nineDigitTaxNumber(stored) : stored;
  if (!stored) {
    problems.push('The business has no tax number. Set it on the page of the business');
  } else if (!taxId) {
    problems.push(
      `The tax number of the business is "${stored}", and a tax number is 9 digits. Correct it on the page of the business`,
    );
  }
  if (!adminBusiness.name) {
    problems.push('The business has no name. Set it on the page of the business');
  }

  return {
    business: {
      businessId: adminBusiness.id,
      name: adminBusiness.name,
      taxId: taxId ?? '',
      reportingPeriod: {
        startDate: fromDate,
        endDate: toDate,
      },
    },
    problems,
  };
}

/** A journal line of the export, with the charge its ledger record belongs to */
export type UniformFormatJournalEntry = JournalEntry & { chargeId: string };

/**
 * The journal of an export: its lines, and what the ledger records they were made from add up to
 * for each account and side, fractions of an agora and amounts too small for a line included.
 */
export type UniformFormatJournal = {
  journalEntries: UniformFormatJournalEntry[];
  ledgerTotals: Map<string, { debit: number; credit: number }>;
};

type LedgerRecord = Awaited<ReturnType<LedgerProvider['getLedgerRecordsByEntities']>>[number];

/**
 * The codes of the errors that refuse an export; their `problems` extension lists every problem.
 * `NOT_BALANCED`: the ledger does not agree with itself. `MISSING_DETAILS`: the details of the
 * business, its accounts or its settings lack something the format requires (the ledger may have
 * problems too). `FAILED`: a step failed for a reason that is not the books.
 */
export const UNIFORM_FORMAT_NOT_BALANCED = 'UNIFORM_FORMAT_NOT_BALANCED';
export const UNIFORM_FORMAT_MISSING_DETAILS = 'UNIFORM_FORMAT_MISSING_DETAILS';
export const UNIFORM_FORMAT_FAILED = 'UNIFORM_FORMAT_FAILED';

const MAX_LISTED = 20;
/** Under half an agora two sums of ledger amounts are the same sum, as ledger generation has it */
const BALANCE_TOLERANCE = 0.005;
const toAgorot = (amount: number) => Math.round(amount * 100) || 0;
const money = (agorot: number) => (agorot / 100).toFixed(2);
/** A sum without the float noise of adding up many amounts, which could decide an exact half agora */
const withoutNoise = (amount: number) => Number(amount.toFixed(8));
/** An opening balance in agorot: exactly half an agora goes away from zero, on both sides */
const openingToAgorot = (amount: number) =>
  Math.sign(amount) * Math.round(withoutNoise(Math.abs(amount) * 100)) || 0;

type Sides = { debit: number; credit: number };
const sideOf = (entry: JournalEntry) => (entry.debitCreditIndicator === '2' ? 'credit' : 'debit');

/** The slots of a ledger record that name an account: up to two on each side */
function slotsOf(record: LedgerRecord) {
  return [
    {
      key: 'c1',
      isCredit: true,
      accountId: record.credit_entity1,
      amount: Number(record.credit_local_amount1 ?? 0),
      foreignAmount: Number(record.credit_foreign_amount1 ?? 0),
    },
    {
      key: 'c2',
      isCredit: true,
      accountId: record.credit_entity2,
      amount: Number(record.credit_local_amount2 ?? 0),
      foreignAmount: Number(record.credit_foreign_amount2 ?? 0),
    },
    {
      key: 'd1',
      isCredit: false,
      accountId: record.debit_entity1,
      amount: Number(record.debit_local_amount1 ?? 0),
      foreignAmount: Number(record.debit_foreign_amount1 ?? 0),
    },
    {
      key: 'd2',
      isCredit: false,
      accountId: record.debit_entity2,
      amount: Number(record.debit_local_amount2 ?? 0),
      foreignAmount: Number(record.debit_foreign_amount2 ?? 0),
    },
  ].filter((slot): slot is typeof slot & { accountId: string } => !!slot.accountId);
}

/** What the slots of ledger records add up to on each side, as the ledger holds them */
function ledgerSides(records: readonly LedgerRecord[]): Sides {
  const sides = { debit: 0, credit: 0 };
  for (const record of records) {
    for (const slot of slotsOf(record)) {
      sides[slot.isCredit ? 'credit' : 'debit'] += slot.amount;
    }
  }
  return sides;
}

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
 * - The amount is in whole agorot, as the file writes it, while the ledger keeps fractions of an
 *   agora. A slot that rounds to nothing is not a line. Where the lines of a charge balance in the
 *   ledger and their rounded amounts differ, the difference (an agora or a few) goes on the
 *   largest line of the charge (the first of them, when several are as large), so the lines
 *   balance as written. A line that this leaves at zero is not written.
 * - The counter account is the first account of the other side.
 */
export function journalFromLedgerRecords(
  ledgerRecords: readonly LedgerRecord[],
): UniformFormatJournal {
  const entries: UniformFormatJournalEntry[] = [];
  const ledgerTotals: UniformFormatJournal['ledgerTotals'] = new Map();
  const charges = new Map<string, { ledger: Sides; lines: UniformFormatJournalEntry[] }>();

  for (const record of ledgerRecords) {
    const isCrypto = isCryptoCurrency(record.currency.toUpperCase() as Currency);
    const firstCreditAccount = record.credit_entity1 ?? record.credit_entity2 ?? undefined;
    const firstDebitAccount = record.debit_entity1 ?? record.debit_entity2 ?? undefined;
    const charge = charges.get(record.charge_id) ?? { ledger: { debit: 0, credit: 0 }, lines: [] };
    charges.set(record.charge_id, charge);

    let lineNumber = 1;
    for (const slot of slotsOf(record)) {
      const side = slot.isCredit ? 'credit' : 'debit';
      charge.ledger[side] += slot.amount;
      const accountTotals = ledgerTotals.get(slot.accountId) ?? { debit: 0, credit: 0 };
      accountTotals[side] += slot.amount;
      ledgerTotals.set(slot.accountId, accountTotals);
      const agorot = toAgorot(slot.amount);
      if (agorot === 0) {
        continue;
      }

      const entry: UniformFormatJournalEntry = {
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
        amount: agorot / 100,
        foreignCurrencyAmount:
          slot.foreignAmount !== 0 && !isCrypto ? slot.foreignAmount : undefined,
        matchingField1: record.charge_id,
        matchingField2: undefined,
        entryDate: dateToTimelessDateString(record.created_at),
      };
      entries.push(entry);
      charge.lines.push(entry);
      lineNumber++;
    }
  }

  // rounding each line on its own can leave a charge that balances an agora or a few apart
  const dropped = new Set<UniformFormatJournalEntry>();
  for (const { ledger, lines } of charges.values()) {
    if (lines.length === 0 || Math.abs(ledger.debit - ledger.credit) >= BALANCE_TOLERANCE) {
      continue;
    }
    const written = agorotSides(lines);
    const surplusDebit = written.debit - written.credit;
    if (surplusDebit === 0) {
      continue;
    }
    const largest = lines.reduce((a, b) => (Math.abs(b.amount) > Math.abs(a.amount) ? b : a));
    const corrected =
      toAgorot(largest.amount) + (sideOf(largest) === 'debit' ? -surplusDebit : surplusDebit);
    largest.amount = corrected / 100;
    if (corrected === 0) {
      dropped.add(largest);
    }
  }
  if (dropped.size === 0) {
    return { journalEntries: entries, ledgerTotals };
  }

  // the lines of a record stay numbered 1, 2, 3 without the one that is not written
  const lineNumbers = new Map<string, number>();
  const journalEntries = entries.filter(entry => !dropped.has(entry));
  for (const entry of journalEntries) {
    const recordId = entry.id.slice(entry.id.indexOf('-') + 1);
    const lineNumber = (lineNumbers.get(recordId) ?? 0) + 1;
    lineNumbers.set(recordId, lineNumber);
    entry.transactionLineNumber = lineNumber;
  }
  return { journalEntries, ledgerTotals };
}

/** What journal lines add up to on each side, in agorot */
function agorotSides(entries: readonly JournalEntry[]): Sides {
  const sides = { debit: 0, credit: 0 };
  for (const entry of entries) {
    sides[sideOf(entry)] += toAgorot(entry.amount);
  }
  return sides;
}

export async function journalEntriesForUniformFormat(
  injector: Injector,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<UniformFormatJournal> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  // The cut is by invoice date (field 1362), the date the books are kept by. This is the read the
  // account records (accountsForUniformFormat) add up their period from, with the same arguments,
  // so the journal lines and the accounts cover the same ledger records and both agree with the
  // trial balance. The value date (field 1363) takes no part in it: a record invoiced in the
  // period and paid after it is in, one invoiced before the period and paid in it is out.
  const ledgerRecords = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByEntities({ ownerIds: [ownerId], fromDate, toDate });

  return journalFromLedgerRecords(ledgerRecords);
}

/**
 * Makes the account records (B110) and the journal lines (B100) of an export one set of books, and
 * says what stands in the way.
 *
 * - The totals of an account for the period (fields 1415 and 1416) are its journal lines added
 *   up, in whole agorot, so the file ties as written. They can differ from the trial balance,
 *   which adds up the ledger's fractions of an agora, by the rounding of the lines.
 * - That the lines and the account were read from the same ledger records is checked before any
 *   rounding: what the records behind the lines add up to for the account has to be what the
 *   account record has for the period. A difference is a problem. So is an account that has lines
 *   and no account record.
 * - A charge whose lines in the period do not balance is looked up whole. When its ledger
 *   balances, part of it is dated outside the period (a transfer that left one account before the
 *   year end and reached the other after it): the export goes through with a warning that names
 *   the charge and the sums. When its ledger does not balance, it is a problem.
 */
export async function reconcileUniformFormat(
  injector: Injector,
  { journalEntries, ledgerTotals }: UniformFormatJournal,
  ledgerAccounts: readonly Account[],
): Promise<{ accounts: Account[]; problems: string[]; warnings: string[] }> {
  const problems: string[] = [];
  const warnings: string[] = [];

  const byCharge = Map.groupBy(journalEntries, entry => entry.chargeId);
  const unbalanced = [...byCharge].filter(([, lines]) => {
    const { debit, credit } = agorotSides(lines);
    return debit !== credit;
  });
  const wholeLedgers = await injector
    .get(LedgerProvider)
    .getLedgerRecordsByChargesIdLoader.loadMany(unbalanced.map(([chargeId]) => chargeId));
  for (const [index, [chargeId, lines]] of unbalanced.entries()) {
    const wholeLedger = wholeLedgers[index];
    if (wholeLedger instanceof Error) {
      throw wholeLedger;
    }
    const inPeriod = agorotSides(lines);
    const whole = ledgerSides(wholeLedger);
    if (Math.abs(whole.debit - whole.credit) < BALANCE_TOLERANCE) {
      warnings.push(
        `Charge ${chargeId} (/charges/${chargeId}) has ledger records dated outside the period, so its journal lines in the period do not balance: debit ${money(inPeriod.debit)}, credit ${money(inPeriod.credit)}`,
      );
    } else {
      problems.push(
        `The ledger of charge ${chargeId} (/charges/${chargeId}) does not balance: debit ${money(toAgorot(whole.debit))}, credit ${money(toAgorot(whole.credit))}`,
      );
    }
  }
  if (warnings.length > 0) {
    const period = agorotSides(journalEntries);
    const periodMessage =
      warnings.length === 1
        ? `The journal lines of the period add up to debit ${money(period.debit)} and credit ${money(period.credit)}, because one of its charges has ledger records dated outside it`
        : `The journal lines of the period add up to debit ${money(period.debit)} and credit ${money(period.credit)}, because ${warnings.length} of its charges have ledger records dated outside it`;
    warnings.unshift(periodMessage);
  }

  const byAccount = Map.groupBy(journalEntries, entry => entry.accountId);
  const accountIds = new Set(ledgerAccounts.map(account => account.id));
  for (const [accountId, lines] of byAccount) {
    if (!accountIds.has(accountId)) {
      const { debit, credit } = agorotSides(lines);
      problems.push(
        `Account ${accountId} has journal lines (debit ${money(debit)}, credit ${money(credit)}) and no account record`,
      );
    }
  }
  const accounts = ledgerAccounts.map(account => {
    const lines = byAccount.get(account.id) ?? [];
    const written = agorotSides(lines);
    const ledgerDebit = account.totalDebits ?? 0;
    const ledgerCredit = account.totalCredits ?? 0;
    // like with like: both are sums of the ledger's own amounts, so rounding takes no part
    const behindLines = ledgerTotals.get(account.id) ?? { debit: 0, credit: 0 };
    if (
      Math.abs(behindLines.debit - ledgerDebit) >= BALANCE_TOLERANCE ||
      Math.abs(behindLines.credit - ledgerCredit) >= BALANCE_TOLERANCE
    ) {
      problems.push(
        `Account "${account.name || account.id}" (${account.id}): the ledger records of its journal lines add up to debit ${money(toAgorot(behindLines.debit))}, credit ${money(toAgorot(behindLines.credit))}, and the ledger has debit ${money(toAgorot(ledgerDebit))}, credit ${money(toAgorot(ledgerCredit))} for it in the period`,
      );
    }
    return {
      ...account,
      totalDebits: written.debit / 100 || undefined,
      totalCredits: written.credit / 100 || undefined,
    };
  });

  return { accounts, problems, warnings };
}

/** A list for a person to read: its first {@link MAX_LISTED} items, and how many more there are */
export function listForMessage(items: readonly string[]): string[] {
  const more = items.length - MAX_LISTED;
  if (more <= 0) {
    return [...items];
  }
  const moreMessage = `And ${more} more`;
  return [...items.slice(0, MAX_LISTED), moreMessage];
}

/**
 * The error that refuses an export because of problems in the books. A GraphQLError, so it
 * reaches the user as written and is not masked as an unexpected one. The message says how many
 * problems there are and lists the first {@link MAX_LISTED}, one a line; `extensions.problems`
 * holds them all.
 */
export function uniformFormatRefusedError(
  code: typeof UNIFORM_FORMAT_NOT_BALANCED | typeof UNIFORM_FORMAT_MISSING_DETAILS,
  problems: readonly string[],
): GraphQLError {
  const headMessage = `The uniform format files were not produced. Problems to fix first: ${problems.length}`;
  return new GraphQLError([headMessage, ...listForMessage(problems)].join('\n'), {
    extensions: { code, problems: [...problems] },
  });
}

/**
 * The ledger sums are credit minus debit. The uniform format writes an account's opening balance
 * (B110 fields 1414 and 1422) the other way round: a debit balance is positive and a credit balance
 * is negative. Zero stays a plain zero, never -0.
 */
export function toDebitPositiveBalance(creditMinusDebit: number): number {
  return creditMinusDebit === 0 ? 0 : -creditMinusDebit;
}

/**
 * The charges that leave the opening balances of a period apart: those whose ledger records from
 * before it do not balance. `gap` is what they add up to in agorot, credit minus debit, and
 * `messages` has one for each of them. Under half an agora a charge balances, as everywhere in the
 * ledger: what many such charges add up to is rounding, and no part of the gap.
 */
async function openingGap(
  injector: Injector,
  ownerId: string,
  beforeDate: TimelessDateString,
): Promise<{ gap: number; messages: string[] }> {
  const charges = await injector
    .get(LedgerProvider)
    .getUnbalancedChargesBeforeDate({ beforeDate, ownerId });

  let gap = 0;
  // the mistakes come first, so that a long list is not cut before them
  const mistakeWarnings: string[] = [];
  const datedAcrossWarnings: string[] = [];
  for (const charge of charges) {
    const chargeId = charge.charge_id;
    const before = { debit: Number(charge.debit_before), credit: Number(charge.credit_before) };
    const whole = { debit: Number(charge.debit), credit: Number(charge.credit) };
    gap += before.credit - before.debit;
    if (Math.abs(withoutNoise(whole.debit - whole.credit)) < BALANCE_TOLERANCE) {
      datedAcrossWarnings.push(
        `Charge ${chargeId} (/charges/${chargeId}) is dated partly before the period and partly after its start, which is normal and needs no fix: its records from before the period are debit ${money(toAgorot(before.debit))}, credit ${money(toAgorot(before.credit))}`,
      );
    } else {
      mistakeWarnings.push(
        `The ledger of charge ${chargeId} (/charges/${chargeId}), from before the period, is a mistake to fix, because it does not balance: debit ${money(toAgorot(whole.debit))}, credit ${money(toAgorot(whole.credit))}`,
      );
    }
  }
  return { gap: openingToAgorot(gap), messages: [...mistakeWarnings, ...datedAcrossWarnings] };
}

/**
 * What goes in the tax number of an account (field 1419): the Israeli dealer number of a customer
 * or a supplier.
 *
 * - A number of digits and spaces goes as it is. The field holds nine digits, so a longer one is
 *   `cut` to its first nine.
 * - The number of an Israeli business may be stored with dashes, which are dropped. With anything
 *   else in it, it is not a number the field can hold (`invalid`).
 * - A foreign business has no Israeli number, and the letters or dashes of its own number do not
 *   fit a numeric field: it is left out (`foreign`). Its digits alone would read as the number of
 *   an Israeli dealer.
 */
function taxNumberOfAccount(
  business: Pick<IGetBusinessesByIdsResult, 'vat_number' | 'country'> | undefined,
): { vatId?: string; issue?: 'invalid' | 'foreign' | 'cut' } {
  const stored = business?.vat_number;
  if (!stored) {
    return {};
  }
  if (/^[\d\s]*$/.test(stored)) {
    return { vatId: stored, issue: stored.replace(/\s/g, '').length > 9 ? 'cut' : undefined };
  }
  if (business.country !== 'ISR') {
    return { issue: 'foreign' };
  }
  const vatId = nineDigitTaxNumber(stored);
  return vatId ? { vatId } : { issue: 'invalid' };
}

/**
 * The account records of an export. `problems` lists every detail or setting the format requires and
 * the books lack, for the export to be refused with all of them at once: the accounts are complete
 * only when it is empty. `warnings` is what to know about files that can be produced.
 *
 * The opening balances are in whole agorot and add up to zero as written: the retained earnings
 * account carries what rounding them leaves. Where it cannot, or where the ledger from before the
 * period does not balance, a warning says by how much they are apart.
 */
export async function accountsForUniformFormat(
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
  fromDate: TimelessDateString,
  toDate: TimelessDateString,
): Promise<{ accounts: Account[]; problems: string[]; warnings: string[] }> {
  const { injector } = context;
  const problems: string[] = [];
  const warnings: string[] = [];

  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const { ownerId, defaultLocalCurrency, defaultTaxCategoryId } = adminContext;
  const retainedEarningsAccountId =
    adminContext.general.taxCategories.retainedEarningsTaxCategoryId;

  const financialEntitiesPromise = injector
    .get(FinancialEntitiesProvider)
    .getAllFinancialEntities();

  const [financialEntities, timeline, sortCodes] = await Promise.all([
    financialEntitiesPromise,
    injector.get(ClassificationHistoryProvider).getTimeline(),
    injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ownerId),
  ]);

  // the accounts as they were classified in the year the period ends in, as on the trial balance
  const financialEntitiesMap = new Map(
    timeline
      .entitiesAt(financialEntities, reportYearOfPeriod(toDate))
      .map(entity => [entity.id, entity]),
  );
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

  // The opening balance of an account in the local currency is by the rule every report shares
  // (accountOpeningBalance). It asks for the balances before the period and before its year: the
  // latter are the former without the part of the year that came before the period.
  const localBalances = (sums: RawBusinessTransactionsSum[]) =>
    new Map(sums.map(sum => [sum.businessId, sum[defaultLocalCurrency].total]));
  const balancesBeforePeriod = localBalances(beforePeriod);
  const balancesBeforeYear = new Map(balancesBeforePeriod);
  for (const [accountId, balance] of localBalances(yearBeforePeriod)) {
    balancesBeforeYear.set(accountId, (balancesBeforeYear.get(accountId) ?? 0) - balance);
  }
  const openingBalanceOf = (accountId: string) =>
    withoutNoise(
      accountOpeningBalance({
        accountId,
        balancesBeforePeriod,
        balancesBeforeYear,
        isProfitLossEntity: isProfitLossAccount,
        retainedEarningsAccountId: retainedEarningsAccountId ?? null,
      }),
    );

  // The sums that say which accounts have an opening balance, and hold the foreign currency one:
  // of a profit and loss account, only what it accumulated since 1 January.
  const openingSums = [
    ...beforePeriod.filter(sum => !isProfitLossAccount(sum.businessId)),
    ...yearBeforePeriod.filter(sum => isProfitLossAccount(sum.businessId)),
  ];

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
  for (const sum of openingSums) {
    const foreign = Object.values(Currency)
      .filter(currency => currency !== defaultLocalCurrency && !isCryptoCurrency(currency))
      .map(currency => ({ currency, total: sum[currency].total }))
      .find(({ total }) => total !== 0);
    if (sum[defaultLocalCurrency].total !== 0 || foreign) {
      businessesBalance.set(sum.businessId, {
        ILS: { opening: openingBalanceOf(sum.businessId), credit: 0, debit: 0 },
        foreign,
      });
    }
  }

  // The prior years' result opens on the retained earnings account, so that the opening balances
  // of the file add up to zero. That account has a row even with no balance or movement of its
  // own. Under half an agora it is a rounding remainder, not a result.
  const { priorYearsResult } = closeProfitLossBalances(balancesBeforeYear, isProfitLossAccount);
  if (Math.abs(withoutNoise(priorYearsResult)) >= BALANCE_TOLERANCE) {
    if (!retainedEarningsAccountId) {
      problems.push(
        'The years before this period have a profit or loss, and no retained earnings account is set to carry it. Create a balance sheet tax category for retained earnings and choose it in the settings of the business',
      );
    } else if (isProfitLossAccount(retainedEarningsAccountId)) {
      problems.push(
        'The retained earnings account set for the business has a profit and loss sort code (800 to 999). Give it a balance sheet sort code',
      );
    } else if (!businessesBalance.has(retainedEarningsAccountId)) {
      businessesBalance.set(retainedEarningsAccountId, {
        ILS: { opening: openingBalanceOf(retainedEarningsAccountId), credit: 0, debit: 0 },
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

  const sortCodesMap = new Map(sortCodes.map(code => [code.key, code.name ?? '']));

  // The openings are written in whole agorot, and rounding each on its own can leave them an agora
  // or a few apart. The retained earnings account carries the difference, as on the financial
  // statements. With a problem above, the earlier years' result is on no account, and there are no
  // files to write.
  if (problems.length === 0) {
    const balances = [...businessesBalance.values()];
    const unrounded = withoutNoise(balances.reduce((total, { ILS }) => total + ILS.opening, 0));
    // a difference the ledger itself has is not all rounding: some of its charges may be the cause
    const { gap, messages } =
      Math.abs(unrounded) >= BALANCE_TOLERANCE
        ? await openingGap(injector, ownerId, fromDate)
        : { gap: 0, messages: [] };

    for (const { ILS } of balances) {
      ILS.opening = openingToAgorot(ILS.opening) / 100;
    }
    const leftover =
      gap - balances.reduce((total, { ILS }) => total + openingToAgorot(ILS.opening), 0);

    if (leftover !== 0) {
      const existing = businessesBalance.get(retainedEarningsAccountId ?? '');
      const sortCode = financialEntitiesMap.get(retainedEarningsAccountId ?? '')?.sort_code;
      if (
        !retainedEarningsAccountId ||
        isProfitLossAccount(retainedEarningsAccountId) ||
        // a new row for an agora is not to be what refuses the export
        (!existing && !(sortCode && sortCodesMap.get(sortCode)))
      ) {
        warnings.push(
          `Rounding each opening balance to a whole agora leaves a difference of ${money(Math.abs(leftover))} between them, and no retained earnings account can carry it: it is not set, or its sort code is missing, has no name or is a profit and loss one`,
        );
      } else if (existing) {
        existing.ILS.opening = (openingToAgorot(existing.ILS.opening) + leftover) / 100;
      } else {
        businessesBalance.set(retainedEarningsAccountId, {
          ILS: { opening: leftover / 100, credit: 0, debit: 0 },
        });
      }
    }

    if (gap !== 0) {
      const written = { debit: 0, credit: 0 };
      for (const { ILS } of businessesBalance.values()) {
        written[ILS.opening < 0 ? 'debit' : 'credit'] += Math.abs(openingToAgorot(ILS.opening));
      }
      const gapMessage =
        messages.length === 1
          ? `The opening balances add up to debit ${money(written.debit)} and credit ${money(written.credit)}, because the ledger records of one charge from before the period do not balance`
          : `The opening balances add up to debit ${money(written.debit)} and credit ${money(written.credit)}, because the ledger records of ${messages.length} charges from before the period do not balance`;
      // with no account to carry the rounding, that can happen to cancel the gap as written
      if (written.debit !== written.credit) {
        warnings.push(gapMessage);
      }
      warnings.push(...messages.slice(0, MAX_LISTED));
      // a sentence of its own, long enough for the web app to translate it as one
      const more = messages.length - MAX_LISTED;
      if (more > 0) {
        const moreMessage =
          more === 1
            ? 'And one more charge from before the period'
            : `And ${more} more charges from before the period`;
        warnings.push(moreMessage);
      }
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

  /** The charges whose ledger records, up to the end of the period, use an account */
  const chargesOfAccount = async (accountId: string): Promise<string[]> => {
    const records = await injector
      .get(LedgerProvider)
      .getLedgerRecordsByEntities({ ownerIds: [ownerId], entityIds: [accountId], toDate });
    return [...new Set(records.map(record => record.charge_id))];
  };

  const accounts: Account[] = [];
  const namelessSortCodes = new Set<number>();
  for (const [businessId, balance] of Array.from(businessesBalance.entries())) {
    const financialEntity = financialEntitiesMap.get(businessId);
    const sortCode = financialEntity?.sort_code;
    const sortCodeName = sortCode ? sortCodesMap.get(sortCode) : undefined;
    if (!financialEntity) {
      // there is no name to show for it, so say where it is used
      const chargeIds = await chargesOfAccount(businessId);
      problems.push(
        `Account ${businessId} is in the ledger and is not one of the accounts of the business. If it belongs to another business, move its ledger records to an account of this one. Charges that use it: ${chargeIds.length}, the first is /charges/${chargeIds[0]}`,
      );
    } else if (!sortCode && businessId === defaultTaxCategoryId) {
      // a sort code would only hide them: what is wrong is the charges that were posted to it
      const chargeIds = await chargesOfAccount(businessId);
      problems.push(
        `Account "${financialEntity.name}" (${businessId}) is the default tax category, which holds the ledger records of charges with no tax category. Choose a tax category for each of these charges and regenerate its ledger. Charges that use it up to the end of the period: ${chargeIds.length}. All its charges are listed in /tax-categories/${businessId}?tab=charges`,
      );
    } else if (!sortCode) {
      problems.push(
        `Account "${financialEntity.name}" (${businessId}) has no sort code. Choose one for it`,
      );
    } else if (!sortCodeName && !namelessSortCodes.has(sortCode)) {
      namelessSortCodes.add(sortCode);
      problems.push(
        `Sort code ${sortCode} of account "${financialEntity.name}" (${businessId}) has no name in the sort codes of the business. Give it one`,
      );
    }

    const business = businessesMap.get(businessId);
    const { vatId, issue } = taxNumberOfAccount(business);
    if (issue === 'invalid') {
      problems.push(
        `The tax number of account "${financialEntity?.name}" (${businessId}) is "${business?.vat_number}", and the tax number of an Israeli business is 9 digits. Correct it, or set the country of the business if it is a foreign one`,
      );
    } else if (issue === 'foreign') {
      warnings.push(
        `The tax number of account "${financialEntity?.name}" (${businessId}) is left empty in the files: "${business?.vat_number}" is a foreign number, and the field holds an Israeli one`,
      );
    } else if (issue === 'cut') {
      warnings.push(
        `The tax number of account "${financialEntity?.name}" (${businessId}) is "${business?.vat_number}", and the files hold only its first 9 digits`,
      );
    }

    accounts.push({
      id: businessId,
      name: financialEntity?.name,
      sortCode: {
        key: sortCode?.toString() ?? '',
        name: sortCodeName,
      },
      address: {
        // street: businessesMap.get(businessId)?.address?.street,
        // houseNumber: businessesMap.get(businessId)?.address?.houseNumber,
        // city: businessesMap.get(businessId)?.address?.city,
        // zip: businessesMap.get(businessId)?.address?.zip,
        country: business?.country === 'ISR' ? 'IL' : undefined,
      },
      // countryCode: businessesMap.get(businessId)?.countryCode,
      // parentAccountKey: businessesMap.get(businessId)?.parentAccountKey,
      vatId,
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

  return { accounts, problems, warnings };
}
