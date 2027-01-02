import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import {
  compareAnnualFilings,
  compareBalance,
  compareEventsOfAccount,
  compareFactsOfAccount,
  compareNoticesOfAccount,
  comparePeriodsOfYear,
  dueExports,
  summarizeAccount,
} from '../helpers/comparison.helper.js';
import type {
  StoredBalanceLine,
  StoredEvent,
  StoredFiling,
  StoredNotice,
} from '../helpers/current-rows.helper.js';
import type { ExportRequest } from '../helpers/export-requests.helper.js';
import {
  AUTHORITY_ACCOUNT_KINDS,
  AUTHORITY_OF_ACCOUNT,
  AUTHORITY_VIEWS,
  FORMS_OF_VIEW,
  getAuthorityView,
} from '../helpers/views.helper.js';
import {
  AuthorityRecordsProvider,
  type AuthorityAccountRecord,
  type BankMovementRecord,
} from '../providers/authority-records.provider.js';
import type { AuthorityRecordsModule } from '../types.js';

/**
 * Who may read and change what the authorities hold about a business. The typeDefs'
 * `@requiresAnyRole` directives repeat this list as a literal and must be kept in sync with it.
 */
export const AUTHORITY_RECORDS_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'records of the government authorities',
};

const date = (value: string): TimelessDateString => value as TimelessDateString;
const dateOrNull = (value: string | null): TimelessDateString | null =>
  value as TimelessDateString | null;

/** The file with this id, when the caller may read the records of its business. */
export async function readableAccount(
  injector: Injector,
  id: string,
): Promise<AuthorityAccountRecord | null> {
  const account = await injector.get(AuthorityRecordsProvider).getAccountById(id);
  if (!account) return null;
  await resolveReportOwner(injector, account.ownerId, 'read', AUTHORITY_RECORDS_ACCESS);
  return account;
}

const toBalanceLine = (line: StoredBalanceLine) => ({
  id: line.id,
  taxYear: line.taxYear,
  topicCode: line.topicCode,
  topicLabel: line.topicLabel,
  charge: line.charge,
  interestAndLinkage: line.interestAndLinkage,
  fines: line.fines,
  reliefs: line.reliefs,
  payments: line.payments,
  balance: line.balance,
});

const toEventFields = (event: StoredEvent) => ({
  id: event.id,
  valueDate: dateOrNull(event.valueDate),
  registrationDate: dateOrNull(event.registrationDate),
  period: event.period,
  taxYear: event.taxYear,
  topicCode: event.topicCode,
  topicLabel: event.topicLabel,
  eventCode: event.eventCode,
  eventLabel: event.eventLabel,
  meaning: event.meaning,
  amount: event.amount,
  reference: event.reference,
});

const toNoticeFields = (notice: StoredNotice) => ({
  id: notice.id,
  noticeType: notice.noticeType,
  period: notice.period,
  taxYear: notice.taxYear,
  amount: notice.amount,
  state: notice.state,
  issuedAt: dateOrNull(notice.issuedAt),
  dueAt: dateOrNull(notice.dueAt),
  reference: notice.reference,
});

const toSnapshotFiling = (filing: StoredFiling) => ({
  id: filing.id,
  form: filing.form,
  periodFrom: dateOrNull(filing.periodFrom),
  periodTo: dateOrNull(filing.periodTo),
  taxYear: filing.taxYear,
  required: filing.required,
  filed: filing.filed,
  transmittedAt: dateOrNull(filing.transmittedAt),
  filedAt: dateOrNull(filing.filedAt),
  version: filing.version,
  assessmentType: filing.assessmentType,
  daysLate: filing.daysLate,
  figures: Object.entries(filing.figures).map(([name, value]) => ({ name, value })),
  amountDue: filing.amountDue,
  reference: filing.reference,
});

const toBankMovement = (movement: BankMovementRecord) => ({
  id: movement.id,
  chargeId: movement.chargeId,
  date: date(movement.date),
  amount: movement.amount,
  description: movement.description,
  difference: null,
});

export const toExportRequest = (ownerId: string, request: ExportRequest) => ({
  // The key of a view is the same for every business, so the id carries the business too.
  id: `${ownerId}:${request.view.key}`,
  view: request.view,
  reason: request.reason,
  lastAsOfDate: dateOrNull(request.lastAsOfDate),
  daysOverdue: request.daysOverdue,
  wholeHistory: request.wholeHistory,
});

const kindOrder = (kind: AuthorityAccountRecord['kind']): number =>
  AUTHORITY_ACCOUNT_KINDS.indexOf(kind);

export const authorityRecordsResolvers: AuthorityRecordsModule.Resolvers = {
  Query: {
    authorityViews: () => [...AUTHORITY_VIEWS],
    authorityAccounts: async (_, { ownerId: requestedOwnerId }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          AUTHORITY_RECORDS_ACCESS,
        );
        const records = await injector.get(AuthorityRecordsProvider).getOwnerRecords(ownerId);
        return [...records.accounts].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind));
      } catch (error) {
        throw errorSimplifier('Failed to read the files at the authorities', error);
      }
    },
    authorityAccount: async (_, { id }, { injector }) => {
      try {
        return await readableAccount(injector, id);
      } catch (error) {
        throw errorSimplifier('Failed to read the file at the authority', error);
      }
    },
    authoritySnapshot: async (_, { id }, { injector }) => {
      try {
        const snapshot = await injector.get(AuthorityRecordsProvider).getSnapshotById(id);
        if (!snapshot) return null;
        await resolveReportOwner(injector, snapshot.ownerId, 'read', AUTHORITY_RECORDS_ACCESS);
        return snapshot;
      } catch (error) {
        throw errorSimplifier('Failed to read the snapshot', error);
      }
    },
    authorityExportRequests: async (_, { ownerId: requestedOwnerId }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(
          injector,
          requestedOwnerId,
          'read',
          AUTHORITY_RECORDS_ACCESS,
        );
        const requests = await dueExports(injector, ownerId);
        return requests.map(request => toExportRequest(ownerId, request));
      } catch (error) {
        throw errorSimplifier('Failed to list the exports that are due', error);
      }
    },
    authoritySnapshotFile: async (_, { id }, { injector }) => {
      try {
        const file = await injector.get(AuthorityRecordsProvider).getSnapshotFileContent(id);
        if (!file) return null;
        await resolveReportOwner(injector, file.ownerId, 'read', AUTHORITY_RECORDS_ACCESS);
        return {
          id: file.id,
          fileName: file.fileName,
          mimeType: file.mimeType,
          contentBase64: file.contentBase64,
        };
      } catch (error) {
        throw errorSimplifier('Failed to read the exported file', error);
      }
    },
  },
  AuthorityView: {
    targets: view => [...view.targets],
    automatic: view => view.source === 'OPEN_DATA',
    forms: view => [...(FORMS_OF_VIEW[view.key] ?? [])],
  },
  AuthorityAccount: {
    authority: account => AUTHORITY_OF_ACCOUNT[account.kind],
    summary: async (account, _, { injector }) => {
      const summary = await summarizeAccount(injector, account);
      return {
        ...summary,
        lastSnapshotDate: dateOrNull(summary.lastSnapshotDate),
        balanceDate: dateOrNull(summary.balanceDate),
      };
    },
    balance: async (account, _, { injector }) => {
      const balance = await compareBalance(injector, account);
      return {
        id: balance.id,
        asOfDate: dateOrNull(balance.asOfDate),
        authorityBalance: balance.authorityBalance,
        booksBalance: balance.booksBalance,
        booksNote: balance.booksNote,
        difference: balance.difference,
        summaries: balance.summaries.map(summary => ({
          id: summary.snapshot.id,
          view: getAuthorityView(summary.snapshot.viewKey),
          asOfDate: date(summary.snapshot.asOfDate),
          total: summary.total,
          lines: summary.lines.map(toBalanceLine),
        })),
      };
    },
    periods: async (account, { year }, { injector }) => {
      const periods = await comparePeriodsOfYear(injector, account, year);
      return {
        id: periods.id,
        year: periods.year,
        years: periods.years,
        form: periods.form,
        frequency: periods.frequency,
        openDifferences: periods.openDifferences,
        rows: periods.rows.map(row => {
          const names = [
            ...new Set([
              ...Object.keys(row.filing?.figures ?? {}),
              ...Object.keys(row.books?.figures ?? {}),
            ]),
          ];
          return {
            periodFrom: date(row.period.from),
            periodTo: date(row.period.to),
            authorityAmount:
              row.filing?.amountDue ?? (row.flags.includes('NOT_AT_AUTHORITY') ? 0 : null),
            booksAmount: row.books?.amountDue ?? null,
            booksNote: row.books?.note ?? null,
            figures: names.map(name => ({
              name,
              authority: row.filing?.figures[name] ?? null,
              books: row.books?.figures[name] ?? null,
            })),
            filed: row.filing?.filed ?? null,
            filedAt: dateOrNull(row.filing?.filedAt ?? null),
            daysLate: row.filing?.daysLate ?? null,
            version: row.filing?.version ?? null,
            flags: row.flags,
            difference: row.difference,
          };
        }),
      };
    },
    events: async (account, _, { injector }) => {
      const events = await compareEventsOfAccount(injector, account);
      return {
        id: events.id,
        coveredFrom: dateOrNull(events.coveredFrom),
        coveredTo: dateOrNull(events.coveredTo),
        bankNote: events.bankNote,
        rows: events.rows.map(row => ({
          ...toEventFields(row.event),
          fingerprint: row.event.fingerprint,
          matchKind: row.matchKind,
          bankMovement: row.bankMovement ? toBankMovement(row.bankMovement) : null,
          offsetAccountKind: row.offsetAccountKind,
          difference: row.difference,
        })),
        bankOnly: events.bankOnly.map(row => ({
          ...toBankMovement(row.movement),
          difference: row.difference,
        })),
      };
    },
    facts: async (account, _, { injector }) => {
      const facts = await compareFactsOfAccount(injector, account);
      return facts.map(fact => ({
        ...fact,
        asOfDate: dateOrNull(fact.asOfDate),
        validFrom: dateOrNull(fact.validFrom),
      }));
    },
    notices: async (account, _, { injector }) => {
      const notices = await compareNoticesOfAccount(injector, account);
      return notices.map(({ notice, difference }) => ({
        ...toNoticeFields(notice),
        fingerprint: notice.fingerprint,
        difference,
      }));
    },
    annualFilings: async (account, _, { injector }) => {
      const filings = await compareAnnualFilings(injector, account);
      return filings.map(({ filing, figures, booksNote, difference }) => ({
        filingKey: filing.filingKey,
        form: filing.form,
        taxYear: filing.taxYear,
        filed: filing.filed,
        transmittedAt: dateOrNull(filing.transmittedAt),
        filedAt: dateOrNull(filing.filedAt),
        version: filing.version,
        assessmentType: filing.assessmentType,
        daysLate: filing.daysLate,
        amountDue: filing.amountDue,
        reference: filing.reference,
        figures,
        booksNote,
        difference,
      }));
    },
    snapshots: async (account, _, { injector }) => {
      const records = await injector.get(AuthorityRecordsProvider).getOwnerRecords(account.ownerId);
      // The provider lists them newest first.
      return records.snapshots.filter(snapshot => snapshot.accountId === account.id);
    },
  },
  AuthoritySnapshot: {
    accountKind: async (snapshot, _, { injector }) => {
      const records = await injector
        .get(AuthorityRecordsProvider)
        .getOwnerRecords(snapshot.ownerId);
      const account = records.accounts.find(candidate => candidate.id === snapshot.accountId);
      return account?.kind ?? getAuthorityView(snapshot.viewKey).accountKind;
    },
    view: snapshot => getAuthorityView(snapshot.viewKey),
    asOfDate: snapshot => date(snapshot.asOfDate),
    periodFrom: snapshot => dateOrNull(snapshot.periodFrom),
    periodTo: snapshot => dateOrNull(snapshot.periodTo),
    printedBalance: snapshot => snapshot.printedTotals?.balance ?? null,
    printedOpeningBalance: snapshot => snapshot.printedTotals?.openingBalance ?? null,
    rowCount: async (snapshot, _, { injector }) => {
      const rows = await injector.get(AuthorityRecordsProvider).getSnapshotRows(snapshot);
      return (
        rows.balanceLines.length +
        rows.events.length +
        rows.filings.length +
        rows.notices.length +
        rows.facts.length
      );
    },
    check: (snapshot, _, { injector }) =>
      injector.get(AuthorityRecordsProvider).checkStoredSnapshot(snapshot),
    rows: async (snapshot, _, { injector }) => {
      const rows = await injector.get(AuthorityRecordsProvider).getSnapshotRows(snapshot);
      return {
        balanceLines: rows.balanceLines.map(toBalanceLine),
        events: rows.events.map(toEventFields),
        filings: rows.filings.map(toSnapshotFiling),
        notices: rows.notices.map(toNoticeFields),
        facts: rows.facts.map(fact => ({
          id: fact.id,
          key: fact.key,
          value: fact.value,
          validFrom: dateOrNull(fact.validFrom),
        })),
      };
    },
    files: (snapshot, _, { injector }) =>
      injector.get(AuthorityRecordsProvider).getSnapshotFiles(snapshot),
  },
};
