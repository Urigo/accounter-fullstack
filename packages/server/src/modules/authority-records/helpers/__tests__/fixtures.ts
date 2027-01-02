/** Made-up rows for the tests of this module. No figure here is anybody's. */
import type {
  SnapshotInfo,
  StoredBalanceLine,
  StoredEvent,
  StoredFact,
  StoredFiling,
  StoredNotice,
} from '../current-rows.helper.js';
import type { StoredResolution } from '../differences.helper.js';
import {
  eventFingerprints,
  filingKey,
  noticeFingerprints,
  type EventRow,
  type FilingRow,
  type NoticeRow,
  type SnapshotRows,
} from '../rows.helper.js';

export const ACCOUNT = '00000000-0000-4000-8000-0000000000a1';
export const OTHER_ACCOUNT = '00000000-0000-4000-8000-0000000000a2';

export function rows(partial: Partial<SnapshotRows> = {}): SnapshotRows {
  return {
    asOfDate: '2026-03-31',
    printedTotals: null,
    balanceLines: [],
    events: [],
    filings: [],
    notices: [],
    facts: [],
    ...partial,
  };
}

export function line(balance: number, taxYear: number | null = null, topicCode: string | null = null) {
  return {
    taxYear,
    topicCode,
    topicLabel: null,
    charge: null,
    interestAndLinkage: null,
    fines: null,
    reliefs: null,
    payments: null,
    balance,
  };
}

export function event(partial: Partial<EventRow> & { amount: number }): EventRow {
  return {
    registrationDate: null,
    valueDate: '2026-02-15',
    period: null,
    taxYear: null,
    topicCode: null,
    topicLabel: null,
    eventCode: null,
    eventLabel: null,
    meaning: 'OTHER',
    reference: null,
    details: null,
    ...partial,
  };
}

export function filing(partial: Partial<FilingRow> = {}): FilingRow {
  return {
    form: 'VAT_PERIODIC',
    periodFrom: '2026-01-01',
    periodTo: '2026-01-31',
    taxYear: 2026,
    required: null,
    filed: true,
    transmittedAt: null,
    filedAt: null,
    version: 'ORIGINAL',
    assessmentType: null,
    daysLate: null,
    figures: {},
    amountDue: null,
    reference: null,
    ...partial,
  };
}

let sequence = 0;
export function snapshot(partial: Partial<SnapshotInfo> & { viewKey: string }): SnapshotInfo {
  sequence += 1;
  return {
    id: `snapshot-${String(sequence).padStart(4, '0')}`,
    accountId: ACCOUNT,
    asOfDate: '2026-03-31',
    status: 'CONFIRMED',
    confirmedAt: new Date('2026-04-01T08:00:00Z'),
    createdAt: new Date('2026-04-01T07:00:00Z'),
    ...partial,
  };
}

export function resolution(partial: Partial<StoredResolution> & { subjectKey: string }): StoredResolution {
  return {
    kind: 'EXPLAINED',
    note: 'A made-up reason',
    authorityValue: null,
    booksValue: null,
    difference: null,
    chargeId: null,
    resolvedBy: null,
    resolvedAt: new Date('2026-04-02T08:00:00Z'),
    ...partial,
  };
}

export const resolutionsOf = (...list: StoredResolution[]): Map<string, StoredResolution> =>
  new Map(list.map(item => [item.subjectKey, item]));

/** The rows of one export as they are stored: each with an id, its snapshot and its key. */
export function storedEvents(snapshotId: string, events: EventRow[]): StoredEvent[] {
  const fingerprints = eventFingerprints(events);
  return events.map((row, index) => ({
    ...row,
    id: `${snapshotId}-event-${index}`,
    snapshotId,
    fingerprint: fingerprints[index],
  }));
}

export function storedFilings(snapshotId: string, filings: FilingRow[]): StoredFiling[] {
  return filings.map((row, index) => ({
    ...row,
    id: `${snapshotId}-filing-${index}`,
    snapshotId,
    filingKey: filingKey(row),
  }));
}

export function storedNotices(snapshotId: string, notices: NoticeRow[]): StoredNotice[] {
  const fingerprints = noticeFingerprints(notices);
  return notices.map((row, index) => ({
    ...row,
    id: `${snapshotId}-notice-${index}`,
    snapshotId,
    fingerprint: fingerprints[index],
  }));
}

export function storedLines(
  snapshotId: string,
  lines: Array<ReturnType<typeof line>>,
): StoredBalanceLine[] {
  return lines.map((row, index) => ({ ...row, id: `${snapshotId}-line-${index}`, snapshotId }));
}

export function storedFacts(
  snapshotId: string,
  facts: Array<{ key: string; value: string; validFrom?: string | null }>,
): StoredFact[] {
  return facts.map((row, index) => ({
    validFrom: null,
    ...row,
    id: `${snapshotId}-fact-${index}`,
    snapshotId,
  }));
}

export function notice(partial: Partial<NoticeRow> = {}): NoticeRow {
  return {
    noticeType: 'Demand for payment',
    period: null,
    taxYear: 2025,
    amount: 350,
    state: null,
    issuedAt: '2026-02-10',
    dueAt: null,
    reference: null,
    details: null,
    ...partial,
  };
}
