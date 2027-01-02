/**
 * What has to be exported from the authorities' systems now.
 *
 * A snapshot ages. Each view says how old its newest snapshot may get, and this list is what a
 * business asks its representative for: the views that were never loaded and those that are too
 * old, with where each is found and how it is exported.
 */
import type { SnapshotInfo } from './current-rows.helper.js';
import {
  AUTHORITY_VIEWS,
  type AuthorityAccountKind,
  type AuthorityViewDefinition,
} from './views.helper.js';

export type ExportRequestReason = 'NEVER_LOADED' | 'TOO_OLD';

export interface ExportRequest {
  view: AuthorityViewDefinition;
  reason: ExportRequestReason;
  /** the date of the newest confirmed snapshot, when there is one */
  lastAsOfDate: string | null;
  /** how many days past its age limit the newest snapshot is */
  daysOverdue: number | null;
  /** the export has to cover every year since the file was opened */
  wholeHistory: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

const daysBetween = (from: string, to: string): number =>
  Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/**
 * The exports that are due on `today`, the ones that were never loaded first and then the most
 * overdue.
 *
 * Only views a representative exports are listed: what Accounter fetches itself is never asked
 * for. `accountKinds` are the files the business has at the authorities.
 */
export function exportRequests({
  snapshots,
  accountKindOf,
  accountKinds,
  today,
}: {
  snapshots: readonly SnapshotInfo[];
  /** the kind of the account a snapshot belongs to */
  accountKindOf: (accountId: string) => AuthorityAccountKind | undefined;
  accountKinds: readonly AuthorityAccountKind[];
  today: string;
}): ExportRequest[] {
  const newest = new Map<string, string>();
  for (const snapshot of snapshots) {
    if (snapshot.status === 'DRAFT') continue;
    if (!accountKindOf(snapshot.accountId)) continue;
    const known = newest.get(snapshot.viewKey);
    if (!known || snapshot.asOfDate > known) newest.set(snapshot.viewKey, snapshot.asOfDate);
  }

  const requests: ExportRequest[] = [];
  for (const view of AUTHORITY_VIEWS) {
    if (view.source !== 'REPRESENTATIVE_EXPORT') continue;
    if (!accountKinds.includes(view.accountKind)) continue;
    const lastAsOfDate = newest.get(view.key) ?? null;
    if (!lastAsOfDate) {
      requests.push({
        view,
        reason: 'NEVER_LOADED',
        lastAsOfDate: null,
        daysOverdue: null,
        wholeHistory: view.needsHistory,
      });
      continue;
    }
    // A view that is exported when something happens does not age.
    if (view.maxAgeDays == null) continue;
    const daysOverdue = daysBetween(lastAsOfDate, today) - view.maxAgeDays;
    if (daysOverdue > 0) {
      requests.push({ view, reason: 'TOO_OLD', lastAsOfDate, daysOverdue, wholeHistory: false });
    }
  }

  return requests.sort(
    (a, b) =>
      Number(b.reason === 'NEVER_LOADED') - Number(a.reason === 'NEVER_LOADED') ||
      (b.daysOverdue ?? 0) - (a.daysOverdue ?? 0),
  );
}
