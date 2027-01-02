/**
 * Puts what an authority holds next to what the books say, for one file of a business.
 *
 * Everything here reads: the authority's side from the confirmed snapshots, the books' side the
 * way the rest of Accounter reads it. The pure rules live in the helpers next to this one; this
 * file only fetches and joins, so that a resolver and the mutation that records a decision see
 * the same difference.
 */
import type { Injector } from 'graphql-modules';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { AuthorityBooksProvider, PERIODIC_FORM } from '../providers/authority-books.provider.js';
import {
  AuthorityRecordsProvider,
  type AuthorityAccountRecord,
  type AuthoritySnapshotRecord,
  type BankMovementRecord,
  type OwnerAuthorityRecords,
} from '../providers/authority-records.provider.js';
import {
  countedSnapshots,
  currentBalances,
  currentEvents,
  currentFacts,
  currentFilings,
  currentNotices,
  type CurrentBalance,
  type CurrentFiling,
  type StoredEvent,
  type StoredNotice,
} from './current-rows.helper.js';
import {
  amountText,
  compareAmounts,
  parseSubjectKey,
  subjectKeys,
  unmatchedAmount,
  type Difference,
  type StoredResolution,
} from './differences.helper.js';
import { compareEvents, type EventMatchKind } from './events.helper.js';
import { exportRequests, type ExportRequest } from './export-requests.helper.js';
import { compareFacts, type FactComparison } from './facts.helper.js';
import { MATCH_WINDOW_DAYS, pairOffsets } from './matching.helper.js';
import { bankNotSearchedNote, nothingToCompareNote } from './notes.helper.js';
import {
  comparePeriods,
  inferFrequency,
  type BooksPeriodFigure,
  type PeriodComparison,
  type ReportingFrequency,
} from './periods.helper.js';
import {
  AUTHORITY_ACCOUNT_KINDS,
  getAuthorityView,
  type AuthorityAccountKind,
} from './views.helper.js';

const NO_RESOLUTIONS: ReadonlyMap<string, StoredResolution> = new Map();

const DAY = 24 * 60 * 60 * 1000;
const shiftDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

function ofAccount(
  records: OwnerAuthorityRecords,
  account: AuthorityAccountRecord,
): { snapshots: AuthoritySnapshotRecord[]; resolutions: ReadonlyMap<string, StoredResolution> } {
  return {
    snapshots: records.snapshots.filter(snapshot => snapshot.accountId === account.id),
    resolutions: records.resolutions.get(account.id) ?? NO_RESOLUTIONS,
  };
}

const load = (injector: Injector, account: AuthorityAccountRecord) =>
  injector.get(AuthorityRecordsProvider).getOwnerRecords(account.ownerId);

// ----- balance -----

export interface BalanceComparison {
  id: string;
  asOfDate: string | null;
  authorityBalance: number | null;
  booksBalance: number | null;
  booksNote: string | null;
  difference: Difference;
  summaries: CurrentBalance[];
}

export async function compareBalance(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<BalanceComparison> {
  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  const subjectKey = subjectKeys.balance();
  const resolution = resolutions.get(subjectKey);
  const summaries = currentBalances(snapshots, records.balanceLines);
  const newest = summaries[0];
  if (!newest) {
    return {
      id: account.id,
      asOfDate: null,
      authorityBalance: null,
      booksBalance: null,
      booksNote: null,
      difference: compareAmounts({ subjectKey, authority: null, books: null, resolution }),
      summaries,
    };
  }
  const books = await injector
    .get(AuthorityBooksProvider)
    .balanceOn(account.ownerId, account.kind, newest.snapshot.asOfDate);
  return {
    id: account.id,
    asOfDate: newest.snapshot.asOfDate,
    authorityBalance: newest.total,
    booksBalance: books.balance,
    booksNote: books.note,
    difference: compareAmounts({
      subjectKey,
      authority: newest.total,
      books: books.balance,
      resolution,
    }),
    summaries,
  };
}

// ----- periods -----

export interface PeriodsComparison {
  id: string;
  year: number;
  years: number[];
  form: string | null;
  frequency: ReportingFrequency | null;
  rows: PeriodComparison[];
  openDifferences: number;
}

const yearOfFiling = (filing: CurrentFiling): number | null =>
  filing.taxYear ?? (filing.periodFrom ? Number(filing.periodFrom.slice(0, 4)) : null);

export async function comparePeriodsOfYear(
  injector: Injector,
  account: AuthorityAccountRecord,
  requestedYear?: number | null,
): Promise<PeriodsComparison> {
  const today = todayTimelessDate();
  const currentYear = Number(today.slice(0, 4));
  const form = PERIODIC_FORM[account.kind] ?? null;
  if (!form) {
    return {
      id: `${account.id}:${requestedYear ?? currentYear}`,
      year: requestedYear ?? currentYear,
      years: [],
      form: null,
      frequency: null,
      rows: [],
      openDifferences: 0,
    };
  }

  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  const filings = currentFilings(snapshots, records.filings).filter(filing => filing.form === form);
  const years = [
    ...new Set([
      currentYear,
      ...filings.map(yearOfFiling).filter((year): year is number => year != null),
    ]),
  ].sort((a, b) => b - a);
  // The newest year the authority holds reports of, or this year when it holds none.
  const newestHeld = filings.length ? Math.max(...filings.map(f => yearOfFiling(f) ?? 0)) : 0;
  const year = requestedYear ?? (newestHeld || currentYear);
  const frequency = account.reportingFrequency ?? inferFrequency(filings) ?? 'MONTHLY';

  // The books are asked month by month, one after the other: a month of the VAT report loads
  // every document of the month, and the request has one database connection.
  const books = injector.get(AuthorityBooksProvider);
  const booksByMonth = new Map<string, BooksPeriodFigure>();
  for (let month = 1; month <= 12; month++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (`${key}-01` > today) break;
    booksByMonth.set(key, await books.monthFigure(account.ownerId, account.kind, key, injector));
  }

  const rows = comparePeriods({
    form,
    year,
    frequency,
    filings,
    booksByMonth,
    resolutions,
    today,
  });
  return {
    id: `${account.id}:${year}`,
    year,
    years,
    form,
    frequency,
    rows,
    openDifferences: rows.filter(row => row.difference.status === 'OPEN').length,
  };
}

// ----- events -----

export interface EventRowComparison {
  event: StoredEvent;
  matchKind: EventMatchKind;
  bankMovement: BankMovementRecord | null;
  offsetAccountKind: AuthorityAccountKind | null;
  difference: Difference;
}

export interface EventsView {
  id: string;
  rows: EventRowComparison[];
  bankOnly: Array<{ movement: BankMovementRecord; difference: Difference }>;
  coveredFrom: string | null;
  coveredTo: string | null;
  bankNote: string | null;
}

const dateOf = (event: StoredEvent): string | null => event.valueDate ?? event.registrationDate;

/** The offsets of every file of the business, paired across files. */
function offsetsOf(records: OwnerAuthorityRecords): {
  pairs: Map<string, string>;
  accountOf: Map<string, string>;
} {
  const accountOf = new Map<string, string>();
  const offsets = records.accounts.flatMap(account =>
    currentEvents(ofAccount(records, account).snapshots, records.events)
      .filter(event => event.meaning === 'OFFSET' && dateOf(event))
      .map(event => {
        accountOf.set(event.fingerprint, account.id);
        return {
          key: event.fingerprint,
          date: dateOf(event)!,
          amount: event.amount,
          accountId: account.id,
        };
      }),
  );
  return { pairs: pairOffsets(offsets), accountOf };
}

export async function compareEventsOfAccount(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<EventsView> {
  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  const events = currentEvents(snapshots, records.events);
  if (!events.length) {
    return {
      id: account.id,
      rows: [],
      bankOnly: [],
      coveredFrom: null,
      coveredTo: null,
      bankNote: null,
    };
  }

  const eventSnapshots = countedSnapshots(snapshots).filter(snapshot =>
    getAuthorityView(snapshot.viewKey).targets.includes('EVENTS'),
  );
  const dates = events.map(dateOf).filter((date): date is string => !!date);
  const starts = [
    ...dates,
    ...eventSnapshots.map(s => s.periodFrom).filter((d): d is string => !!d),
  ];
  const coveredFrom = starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null;
  const coveredTo = eventSnapshots.length
    ? eventSnapshots.map(s => s.asOfDate).reduce((a, b) => (a > b ? a : b))
    : null;

  const businessIds = await injector
    .get(AuthorityBooksProvider)
    .authorityBusinessIds(account.ownerId, account.kind);
  let bankMovements: BankMovementRecord[] | null = null;
  let bankNote: string | null = null;
  if (!businessIds.length) {
    bankNote = bankNotSearchedNote();
  } else if (coveredFrom && coveredTo) {
    bankMovements = await injector
      .get(AuthorityRecordsProvider)
      .getBankMovements(
        account.ownerId,
        businessIds,
        shiftDays(coveredFrom, -MATCH_WINDOW_DAYS),
        shiftDays(coveredTo, MATCH_WINDOW_DAYS),
      );
  }

  const { pairs, accountOf } = offsetsOf(records);
  const comparison = compareEvents({
    events,
    bankMovements,
    offsetPairs: pairs,
    resolutions,
    coveredFrom,
    coveredTo,
  });
  const bankById = new Map((bankMovements ?? []).map(movement => [movement.id, movement]));
  const kindOfAccount = new Map(records.accounts.map(a => [a.id, a.kind]));

  return {
    id: account.id,
    rows: comparison.rows
      .map(row => ({
        event: row.event,
        matchKind: row.matchKind,
        bankMovement: row.bankMovementId ? (bankById.get(row.bankMovementId) ?? null) : null,
        offsetAccountKind: row.offsetWith
          ? (kindOfAccount.get(accountOf.get(row.offsetWith) ?? '') ?? null)
          : null,
        difference: row.difference,
      }))
      .sort(
        (a, b) =>
          (dateOf(b.event) ?? '').localeCompare(dateOf(a.event) ?? '') ||
          a.event.fingerprint.localeCompare(b.event.fingerprint),
      ),
    bankOnly: comparison.bankOnly
      .map(row => ({ movement: bankById.get(row.bankMovementId)!, difference: row.difference }))
      .filter(row => row.movement)
      .sort((a, b) => b.movement.date.localeCompare(a.movement.date)),
    coveredFrom,
    coveredTo,
    bankNote,
  };
}

// ----- facts -----

export async function compareFactsOfAccount(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<FactComparison[]> {
  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  const books = await injector.get(AuthorityBooksProvider).facts(account, todayTimelessDate());
  return compareFacts({
    accountKind: account.kind,
    facts: currentFacts(snapshots, records.facts),
    books,
    resolutions,
  });
}

// ----- notices -----

export interface NoticeComparison {
  notice: StoredNotice;
  difference: Difference;
}

export async function compareNoticesOfAccount(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<NoticeComparison[]> {
  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  return currentNotices(snapshots, records.notices).map(notice => {
    const subjectKey = subjectKeys.notice(notice.fingerprint);
    const resolution = resolutions.get(subjectKey);
    return {
      notice,
      // A letter that demands an amount stays open until somebody decides about it.
      difference: notice.amount
        ? unmatchedAmount({ subjectKey, amount: notice.amount, resolution })
        : compareAmounts({ subjectKey, authority: null, books: null, resolution }),
    };
  });
}

// ----- annual filings -----

export interface AnnualFilingComparison {
  filing: CurrentFiling;
  figures: Array<{ name: string; authority: number | null; books: number | null }>;
  booksNote: string | null;
  difference: Difference;
}

/** The forms whose taxable income the tax adjustment document of the year also states. */
const FORMS_WITH_TAXABLE_INCOME: ReadonlySet<string> = new Set([
  'ANNUAL_REPORT_1214',
  'ASSESSMENT',
]);

export async function compareAnnualFilings(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<AnnualFilingComparison[]> {
  const records = await load(injector, account);
  const { snapshots, resolutions } = ofAccount(records, account);
  const periodicForm = PERIODIC_FORM[account.kind];
  const filings = currentFilings(snapshots, records.filings)
    .filter(filing => filing.form !== periodicForm)
    .sort(
      (a, b) =>
        (yearOfFiling(b) ?? 0) - (yearOfFiling(a) ?? 0) || a.filingKey.localeCompare(b.filingKey),
    );

  const books = injector.get(AuthorityBooksProvider);
  const comparisons: AnnualFilingComparison[] = [];
  for (const filing of filings) {
    const year = yearOfFiling(filing) ?? 0;
    const subjectKey = subjectKeys.filing(filing.form, year);
    const resolution = resolutions.get(subjectKey);
    const authorityIncome = filing.figures.taxableIncome ?? null;
    let booksIncome: number | null = null;
    let booksNote: string | null = nothingToCompareNote();
    if (FORMS_WITH_TAXABLE_INCOME.has(filing.form) && year && authorityIncome != null) {
      const income = await books.taxableIncomeOfYear(account.ownerId, year);
      booksIncome = income.amount;
      booksNote = income.note;
    }
    comparisons.push({
      filing,
      figures: Object.entries(filing.figures).map(([name, authority]) => ({
        name,
        authority,
        books: name === 'taxableIncome' ? booksIncome : null,
      })),
      booksNote,
      difference: compareAmounts({
        subjectKey,
        authority: authorityIncome,
        books: booksIncome,
        resolution,
      }),
    });
  }
  return comparisons;
}

// ----- the list of exports that are due -----

export async function dueExports(injector: Injector, ownerId: string): Promise<ExportRequest[]> {
  const records = await injector.get(AuthorityRecordsProvider).getOwnerRecords(ownerId);
  const kindOf = new Map(records.accounts.map(account => [account.id, account.kind]));
  return exportRequests({
    snapshots: records.snapshots,
    accountKindOf: accountId => kindOf.get(accountId),
    // Every kind of file is asked for, also before the business recorded it: the first list of
    // exports is made before anything was loaded.
    accountKinds: AUTHORITY_ACCOUNT_KINDS,
    today: todayTimelessDate(),
  });
}

// ----- the headline of a file -----

export interface AccountSummary {
  lastSnapshotDate: string | null;
  balanceDate: string | null;
  authorityBalance: number | null;
  booksBalance: number | null;
  balanceStatus: Difference['status'];
  openDifferences: number;
  draftSnapshots: number;
  dueExports: number;
}

const isOpen = (difference: Difference): boolean => difference.status === 'OPEN';

export async function summarizeAccount(
  injector: Injector,
  account: AuthorityAccountRecord,
): Promise<AccountSummary> {
  const records = await load(injector, account);
  const { snapshots } = ofAccount(records, account);
  const balance = await compareBalance(injector, account);
  const events = await compareEventsOfAccount(injector, account);
  const facts = await compareFactsOfAccount(injector, account);
  const notices = await compareNoticesOfAccount(injector, account);
  const filings = await compareAnnualFilings(injector, account);
  const due = await dueExports(injector, account.ownerId);
  const counted = countedSnapshots(snapshots);
  return {
    lastSnapshotDate: counted[0]?.asOfDate ?? null,
    balanceDate: balance.asOfDate,
    authorityBalance: balance.authorityBalance,
    booksBalance: balance.booksBalance,
    balanceStatus: balance.difference.status,
    openDifferences:
      Number(isOpen(balance.difference)) +
      events.rows.filter(row => isOpen(row.difference)).length +
      events.bankOnly.filter(row => isOpen(row.difference)).length +
      facts.filter(row => isOpen(row.difference)).length +
      notices.filter(row => isOpen(row.difference)).length +
      filings.filter(row => isOpen(row.difference)).length,
    draftSnapshots: snapshots.filter(snapshot => snapshot.status === 'DRAFT').length,
    dueExports: due.filter(request => request.view.accountKind === account.kind).length,
  };
}

// ----- one difference, as it stands now -----

export interface CurrentDifference {
  difference: Difference;
  /** the two values as shown, which a decision records */
  authorityValue: string | null;
  booksValue: string | null;
}

/**
 * The difference a subject key names, worked out now. A decision is written for what the server
 * sees, never for figures a client sends. Null when the file has no such subject.
 */
export async function currentDifference(
  injector: Injector,
  account: AuthorityAccountRecord,
  subjectKey: string,
): Promise<CurrentDifference | null> {
  const subject = parseSubjectKey(subjectKey);
  if (!subject) return null;
  switch (subject.kind) {
    case 'balance': {
      const balance = await compareBalance(injector, account);
      if (balance.difference.subjectKey !== subjectKey) return null;
      return {
        difference: balance.difference,
        authorityValue: amountText(balance.authorityBalance),
        booksValue: amountText(balance.booksBalance),
      };
    }
    case 'period': {
      const year = Number(subject.rest.slice(subject.rest.lastIndexOf(':') + 1).slice(0, 4));
      if (!Number.isInteger(year)) return null;
      const periods = await comparePeriodsOfYear(injector, account, year);
      const row = periods.rows.find(candidate => candidate.difference.subjectKey === subjectKey);
      return row
        ? {
            difference: row.difference,
            authorityValue: amountText(
              row.filing?.amountDue ?? (row.flags.includes('NOT_AT_AUTHORITY') ? 0 : null),
            ),
            booksValue: amountText(row.books?.amountDue ?? null),
          }
        : null;
    }
    case 'filing': {
      const filings = await compareAnnualFilings(injector, account);
      const row = filings.find(candidate => candidate.difference.subjectKey === subjectKey);
      const income = row?.figures.find(figure => figure.name === 'taxableIncome');
      return row
        ? {
            difference: row.difference,
            authorityValue: amountText(income?.authority ?? null),
            booksValue: amountText(income?.books ?? null),
          }
        : null;
    }
    case 'event': {
      const events = await compareEventsOfAccount(injector, account);
      const row = events.rows.find(candidate => candidate.difference.subjectKey === subjectKey);
      return row
        ? {
            difference: row.difference,
            authorityValue: amountText(row.event.amount),
            booksValue: null,
          }
        : null;
    }
    case 'bank': {
      const events = await compareEventsOfAccount(injector, account);
      const row = events.bankOnly.find(candidate => candidate.difference.subjectKey === subjectKey);
      return row
        ? {
            difference: row.difference,
            authorityValue: null,
            booksValue: amountText(row.movement.amount),
          }
        : null;
    }
    case 'fact': {
      const facts = await compareFactsOfAccount(injector, account);
      const row = facts.find(candidate => candidate.difference.subjectKey === subjectKey);
      return row
        ? {
            difference: row.difference,
            authorityValue: row.authorityValue,
            booksValue: row.booksValue,
          }
        : null;
    }
    case 'notice': {
      const notices = await compareNoticesOfAccount(injector, account);
      const row = notices.find(candidate => candidate.difference.subjectKey === subjectKey);
      return row
        ? {
            difference: row.difference,
            authorityValue: amountText(row.notice.amount),
            booksValue: null,
          }
        : null;
    }
    default:
      return null;
  }
}
