/**
 * What the authority holds now, put together from the snapshots that were confirmed.
 *
 * Snapshots are never overwritten, so "now" has to be worked out: the newest snapshot of a view
 * that shows a state, and for views that add up over time, every movement, letter and report
 * once, however many exports it appeared in.
 */
import type {
  AuthorityFilingVersion,
  BalanceLineRow,
  EventRow,
  FactRow,
  FilingRow,
  NoticeRow,
} from './rows.helper.js';
import { round2 } from './rows.helper.js';
import { AUTHORITY_VIEW_KEYS, getAuthorityView, isAuthorityViewKey } from './views.helper.js';

export type AuthoritySnapshotStatus = 'DRAFT' | 'CONFIRMED' | 'REPLACED';

export interface SnapshotInfo {
  id: string;
  accountId: string;
  viewKey: string;
  asOfDate: string;
  status: AuthoritySnapshotStatus;
  confirmedAt: Date | null;
  createdAt: Date;
}

export type StoredBalanceLine = BalanceLineRow & { id: string; snapshotId: string };
export type StoredEvent = EventRow & { id: string; snapshotId: string; fingerprint: string };
export type StoredFiling = FilingRow & { id: string; snapshotId: string; filingKey: string };
export type StoredNotice = NoticeRow & { id: string; snapshotId: string; fingerprint: string };
export type StoredFact = FactRow & { id: string; snapshotId: string };

const time = (date: Date | null): number => date?.getTime() ?? 0;

/** Newest first: by the date the authority showed it on, then by when it was confirmed. */
export function newestFirst(a: SnapshotInfo, b: SnapshotInfo): number {
  return (
    b.asOfDate.localeCompare(a.asOfDate) ||
    time(b.confirmedAt) - time(a.confirmedAt) ||
    time(b.createdAt) - time(a.createdAt) ||
    b.id.localeCompare(a.id)
  );
}

/** The views are listed from the most telling to the least; rows of an earlier view win. */
const viewRank = (viewKey: string): number => {
  const rank = AUTHORITY_VIEW_KEYS.indexOf(viewKey as (typeof AUTHORITY_VIEW_KEYS)[number]);
  return rank === -1 ? AUTHORITY_VIEW_KEYS.length : rank;
};

/**
 * Of the confirmed snapshots of one view that shows a state, the one that stands: the newest.
 * The others were replaced by it. Returns null when there is none.
 */
export function standingSnapshot(snapshots: readonly SnapshotInfo[]): SnapshotInfo | null {
  const confirmed = snapshots.filter(snapshot => snapshot.status !== 'DRAFT');
  return [...confirmed].sort(newestFirst)[0] ?? null;
}

/** The snapshots whose rows count: confirmed and not replaced, of views that still exist. */
export function countedSnapshots<T extends SnapshotInfo>(snapshots: readonly T[]): T[] {
  return snapshots
    .filter(snapshot => snapshot.status === 'CONFIRMED' && isAuthorityViewKey(snapshot.viewKey))
    .sort(newestFirst);
}

function rowsBySnapshot<T extends { snapshotId: string }>(rows: readonly T[]): Map<string, T[]> {
  const bySnapshot = new Map<string, T[]>();
  for (const row of rows) {
    const list = bySnapshot.get(row.snapshotId);
    if (list) list.push(row);
    else bySnapshot.set(row.snapshotId, [row]);
  }
  return bySnapshot;
}

export interface CurrentBalance {
  snapshot: SnapshotInfo;
  lines: StoredBalanceLine[];
  total: number;
}

/**
 * The balance summaries that stand, newest first. An account can have two (VAT has one by topic
 * and one by year); the first is the one the books are held against.
 */
export function currentBalances(
  snapshots: readonly SnapshotInfo[],
  lines: readonly StoredBalanceLine[],
): CurrentBalance[] {
  const bySnapshot = rowsBySnapshot(lines);
  return countedSnapshots(snapshots)
    .filter(snapshot => getAuthorityView(snapshot.viewKey).targets.includes('BALANCE_LINES'))
    .map(snapshot => {
      const ownLines = bySnapshot.get(snapshot.id) ?? [];
      return {
        snapshot,
        lines: ownLines,
        total: round2(ownLines.reduce((sum, line) => sum + line.balance, 0)),
      };
    });
}

/**
 * Every movement once. A movement that two exports of one view both carry has one fingerprint
 * and is kept from the newer export. A payment that two different views both list (the account
 * status and the detail of payments) has two fingerprints, so such pairs are told by their date
 * and amount, and the one of the more telling view is kept.
 */
export function currentEvents(
  snapshots: readonly SnapshotInfo[],
  events: readonly StoredEvent[],
): StoredEvent[] {
  const bySnapshot = rowsBySnapshot(events);
  const byFingerprint = new Map<string, { event: StoredEvent; viewKey: string }>();
  // Newest first, so the first sighting of a fingerprint is the one to keep.
  for (const snapshot of countedSnapshots(snapshots)) {
    for (const event of bySnapshot.get(snapshot.id) ?? []) {
      if (!byFingerprint.has(event.fingerprint)) {
        byFingerprint.set(event.fingerprint, { event, viewKey: snapshot.viewKey });
      }
    }
  }

  const ranked = [...byFingerprint.values()].sort(
    (a, b) => viewRank(a.viewKey) - viewRank(b.viewKey),
  );
  const moneyMovements = new Map<string, Map<string, number>>();
  const kept: StoredEvent[] = [];
  for (const { event, viewKey } of ranked) {
    if ((event.meaning === 'PAYMENT' || event.meaning === 'REFUND') && event.valueDate) {
      const key = `${event.valueDate}|${round2(event.amount).toFixed(2)}`;
      const perView = moneyMovements.get(key) ?? new Map<string, number>();
      moneyMovements.set(key, perView);
      const seenInThisView = perView.get(viewKey) ?? 0;
      perView.set(viewKey, seenInThisView + 1);
      // Another view already listed at least this many movements of this date and amount.
      const seenElsewhere = Math.max(
        0,
        ...[...perView].filter(([key]) => key !== viewKey).map(([, count]) => count),
      );
      if (seenInThisView < seenElsewhere) continue;
    }
    kept.push(event);
  }

  return kept.sort(
    (a, b) =>
      (b.valueDate ?? b.registrationDate ?? '').localeCompare(
        a.valueDate ?? a.registrationDate ?? '',
      ) || a.fingerprint.localeCompare(b.fingerprint),
  );
}

const VERSION_RANK: Record<AuthorityFilingVersion, number> = {
  ORIGINAL: 0,
  AMENDED: 1,
  SET_BY_AUTHORITY: 2,
};

/** A report as it stands, with the versions of it the authority holds. */
export interface CurrentFiling extends FilingRow {
  filingKey: string;
  /** the rows it was put together from, the standing one first */
  versions: StoredFiling[];
}

/**
 * Every report once, as it stands. Within a snapshot the authority can show the report as it
 * was filed and as it was amended: the later version stands. Two views can describe the same
 * report (its figures in one, when it was filed in the other): what one leaves empty is taken
 * from the other.
 */
export function currentFilings(
  snapshots: readonly SnapshotInfo[],
  filings: readonly StoredFiling[],
): CurrentFiling[] {
  const bySnapshot = rowsBySnapshot(filings);
  const byKey = new Map<string, StoredFiling[]>();
  const counted = countedSnapshots(snapshots);
  // Per view, only the newest snapshot that carries the report speaks for it.
  const spoken = new Set<string>();
  for (const snapshot of [...counted].sort(
    (a, b) => viewRank(a.viewKey) - viewRank(b.viewKey) || newestFirst(a, b),
  )) {
    const rows = [...(bySnapshot.get(snapshot.id) ?? [])].sort(
      (a, b) => VERSION_RANK[b.version] - VERSION_RANK[a.version],
    );
    const keysOfSnapshot = new Set<string>();
    for (const filing of rows) {
      const viewAndKey = `${snapshot.viewKey}|${filing.filingKey}`;
      if (spoken.has(viewAndKey) && !keysOfSnapshot.has(filing.filingKey)) continue;
      spoken.add(viewAndKey);
      keysOfSnapshot.add(filing.filingKey);
      const list = byKey.get(filing.filingKey);
      if (list) list.push(filing);
      else byKey.set(filing.filingKey, [filing]);
    }
  }

  const current: CurrentFiling[] = [];
  for (const [filingKey, versions] of byKey) {
    const [standing] = versions;
    const pick = <K extends keyof FilingRow>(field: K): FilingRow[K] =>
      (versions.find(version => version[field] != null)?.[field] ??
        standing[field]) as FilingRow[K];
    const figures: Record<string, number> = {};
    for (const version of [...versions].reverse()) Object.assign(figures, version.figures);
    current.push({
      filingKey,
      versions,
      form: standing.form,
      periodFrom: standing.periodFrom,
      periodTo: standing.periodTo,
      taxYear: standing.taxYear,
      version: versions.reduce<AuthorityFilingVersion>(
        (highest, version) =>
          VERSION_RANK[version.version] > VERSION_RANK[highest] ? version.version : highest,
        standing.version,
      ),
      required: pick('required'),
      filed: pick('filed'),
      transmittedAt: pick('transmittedAt'),
      filedAt: pick('filedAt'),
      assessmentType: pick('assessmentType'),
      daysLate: pick('daysLate'),
      amountDue: pick('amountDue'),
      reference: pick('reference'),
      figures,
    });
  }
  return current.sort(
    (a, b) =>
      (b.periodFrom ?? String(b.taxYear ?? '')).localeCompare(
        a.periodFrom ?? String(a.taxYear ?? ''),
      ) || a.form.localeCompare(b.form),
  );
}

/** Every letter once, newest first. */
export function currentNotices(
  snapshots: readonly SnapshotInfo[],
  notices: readonly StoredNotice[],
): StoredNotice[] {
  const bySnapshot = rowsBySnapshot(notices);
  const byFingerprint = new Map<string, StoredNotice>();
  for (const snapshot of countedSnapshots(snapshots)) {
    for (const notice of bySnapshot.get(snapshot.id) ?? []) {
      if (!byFingerprint.has(notice.fingerprint)) byFingerprint.set(notice.fingerprint, notice);
    }
  }
  return [...byFingerprint.values()].sort(
    (a, b) =>
      (b.issuedAt ?? '').localeCompare(a.issuedAt ?? '') ||
      a.fingerprint.localeCompare(b.fingerprint),
  );
}

export interface CurrentFact extends StoredFact {
  asOfDate: string;
}

/** Every detail once, as the newest snapshot that carries it shows it. */
export function currentFacts(
  snapshots: readonly SnapshotInfo[],
  facts: readonly StoredFact[],
): CurrentFact[] {
  const bySnapshot = rowsBySnapshot(facts);
  const byKey = new Map<string, CurrentFact>();
  for (const snapshot of countedSnapshots(snapshots)) {
    const rows = [...(bySnapshot.get(snapshot.id) ?? [])].sort((a, b) =>
      (b.validFrom ?? '').localeCompare(a.validFrom ?? ''),
    );
    for (const fact of rows) {
      if (!byKey.has(fact.key)) byKey.set(fact.key, { ...fact, asOfDate: snapshot.asOfDate });
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}
