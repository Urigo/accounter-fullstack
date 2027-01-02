import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { checkSnapshot, type SnapshotCheck } from '../helpers/checks.helper.js';
import {
  standingSnapshot,
  type AuthoritySnapshotStatus,
  type SnapshotInfo,
  type StoredBalanceLine,
  type StoredEvent,
  type StoredFact,
  type StoredFiling,
  type StoredNotice,
} from '../helpers/current-rows.helper.js';
import type { AuthorityResolutionKind, StoredResolution } from '../helpers/differences.helper.js';
import type { ReportingFrequency } from '../helpers/periods.helper.js';
import {
  eventFingerprints,
  filingKey,
  noticeFingerprints,
  type AuthorityEventMeaning,
  type AuthorityFilingVersion,
  type PrintedTotals,
  type SnapshotRows,
} from '../helpers/rows.helper.js';
import { getAuthorityView, type AuthorityAccountKind } from '../helpers/views.helper.js';
import type {
  IDeleteAuthorityResolutionQuery,
  IDeleteAuthoritySnapshotQuery,
  IDeleteAuthoritySnapshotRowsQuery,
  IEnsureAuthorityAccountQuery,
  IGetAuthorityAccountsQuery,
  IGetAuthorityAccountsResult,
  IGetAuthorityBalanceLinesQuery,
  IGetAuthorityBankMovementsQuery,
  IGetAuthorityEventsQuery,
  IGetAuthorityFactsQuery,
  IGetAuthorityFilingsQuery,
  IGetAuthorityNoticesQuery,
  IGetAuthorityResolutionsQuery,
  IGetAuthoritySnapshotFileContentQuery,
  IGetAuthoritySnapshotFilesQuery,
  IGetAuthoritySnapshotForUpdateQuery,
  IGetAuthoritySnapshotsQuery,
  IGetAuthoritySnapshotsResult,
  IInsertAuthorityBalanceLinesQuery,
  IInsertAuthorityEventsQuery,
  IInsertAuthorityFactsQuery,
  IInsertAuthorityFilingsQuery,
  IInsertAuthorityNoticesQuery,
  IInsertAuthoritySnapshotFileQuery,
  IInsertAuthoritySnapshotQuery,
  ISetAuthoritySnapshotStatusQuery,
  IUpdateAuthorityAccountQuery,
  IUpdateAuthoritySnapshotHeaderQuery,
  IUpsertAuthorityResolutionQuery,
} from '../types.js';

const getAuthorityAccounts = sql<IGetAuthorityAccountsQuery>`
  SELECT id, owner_id, kind, file_number, reporting_frequency, note, created_at, updated_at
  FROM accounter_schema.authority_accounts
  WHERE ($ownerId::uuid IS NULL OR owner_id = $ownerId::uuid)
    AND ($id::uuid IS NULL OR id = $id::uuid)
  ORDER BY owner_id, kind;`;

// Returns the row whether it was there or not
const ensureAuthorityAccount = sql<IEnsureAuthorityAccountQuery>`
  INSERT INTO accounter_schema.authority_accounts (owner_id, kind)
  VALUES ($ownerId!, $kind!)
  ON CONFLICT (owner_id, kind) DO UPDATE SET kind = EXCLUDED.kind
  RETURNING id, owner_id, kind, file_number, reporting_frequency, note, created_at, updated_at;`;

const updateAuthorityAccount = sql<IUpdateAuthorityAccountQuery>`
  UPDATE accounter_schema.authority_accounts
  SET file_number = $fileNumber, reporting_frequency = $reportingFrequency, note = $note
  WHERE id = $id! AND owner_id = $ownerId!
  RETURNING id, owner_id, kind, file_number, reporting_frequency, note, created_at, updated_at;`;

const getAuthoritySnapshots = sql<IGetAuthoritySnapshotsQuery>`
  SELECT id, owner_id, account_id, view_key, as_of_date, period_from, period_to, capture_method,
    status, printed_totals, note, captured_by, confirmed_by, confirmed_at, replaced_by, created_at
  FROM accounter_schema.authority_snapshots
  WHERE ($ownerId::uuid IS NULL OR owner_id = $ownerId::uuid)
    AND ($id::uuid IS NULL OR id = $id::uuid)
  ORDER BY as_of_date DESC, created_at DESC;`;

// Locks the snapshot until the transaction ends
const getAuthoritySnapshotForUpdate = sql<IGetAuthoritySnapshotForUpdateQuery>`
  SELECT id, owner_id, account_id, view_key, as_of_date, period_from, period_to, capture_method,
    status, printed_totals, note, captured_by, confirmed_by, confirmed_at, replaced_by, created_at
  FROM accounter_schema.authority_snapshots
  WHERE id = $id!
  FOR UPDATE;`;

const insertAuthoritySnapshot = sql<IInsertAuthoritySnapshotQuery>`
  INSERT INTO accounter_schema.authority_snapshots (
    owner_id, account_id, view_key, as_of_date, period_from, period_to, capture_method, status,
    printed_totals, note, captured_by, confirmed_by, confirmed_at
  )
  VALUES (
    $ownerId!, $accountId!, $viewKey!, $asOfDate!, $periodFrom, $periodTo, $captureMethod!,
    $status!, $printedTotals::jsonb, $note, $capturedBy, $confirmedBy, $confirmedAt
  )
  RETURNING id, owner_id, account_id, view_key, as_of_date, period_from, period_to, capture_method,
    status, printed_totals, note, captured_by, confirmed_by, confirmed_at, replaced_by, created_at;`;

const updateAuthoritySnapshotHeader = sql<IUpdateAuthoritySnapshotHeaderQuery>`
  UPDATE accounter_schema.authority_snapshots
  SET as_of_date = $asOfDate!, period_from = $periodFrom, period_to = $periodTo,
    printed_totals = $printedTotals::jsonb, note = $note
  WHERE id = $id! AND status = 'DRAFT'
  RETURNING id;`;

const setAuthoritySnapshotStatus = sql<ISetAuthoritySnapshotStatusQuery>`
  UPDATE accounter_schema.authority_snapshots
  SET status = $status!,
    confirmed_by = COALESCE($confirmedBy, confirmed_by),
    confirmed_at = COALESCE($confirmedAt, confirmed_at),
    replaced_by = $replacedBy
  WHERE id IN $$ids
  RETURNING id;`;

const deleteAuthoritySnapshot = sql<IDeleteAuthoritySnapshotQuery>`
  DELETE FROM accounter_schema.authority_snapshots
  WHERE id = $id! AND status = 'DRAFT'
  RETURNING id;`;

// The rows of all five kinds go in one statement, so that a snapshot is emptied at once
const deleteAuthoritySnapshotRows = sql<IDeleteAuthoritySnapshotRowsQuery>`
  WITH lines AS (
    DELETE FROM accounter_schema.authority_balance_lines WHERE snapshot_id = $snapshotId!
  ), events AS (
    DELETE FROM accounter_schema.authority_events WHERE snapshot_id = $snapshotId!
  ), filings AS (
    DELETE FROM accounter_schema.authority_filings WHERE snapshot_id = $snapshotId!
  ), notices AS (
    DELETE FROM accounter_schema.authority_notices WHERE snapshot_id = $snapshotId!
  )
  DELETE FROM accounter_schema.authority_facts WHERE snapshot_id = $snapshotId!;`;

const getAuthorityBalanceLines = sql<IGetAuthorityBalanceLinesQuery>`
  SELECT r.id, r.snapshot_id, r.tax_year, r.topic_code, r.topic_label, r.charge,
    r.interest_and_linkage, r.fines, r.reliefs, r.payments, r.balance
  FROM accounter_schema.authority_balance_lines r
  JOIN accounter_schema.authority_snapshots s ON s.id = r.snapshot_id
  WHERE (($snapshotId::uuid IS NULL AND s.status = 'CONFIRMED' AND s.owner_id = $ownerId::uuid)
    OR s.id = $snapshotId::uuid)
  ORDER BY r.snapshot_id, r."position";`;

const getAuthorityEvents = sql<IGetAuthorityEventsQuery>`
  SELECT r.id, r.snapshot_id, r.registration_date, r.value_date, r.period, r.tax_year,
    r.topic_code, r.topic_label, r.event_code, r.event_label, r.meaning, r.amount, r.reference,
    r.details, r.fingerprint
  FROM accounter_schema.authority_events r
  JOIN accounter_schema.authority_snapshots s ON s.id = r.snapshot_id
  WHERE (($snapshotId::uuid IS NULL AND s.status = 'CONFIRMED' AND s.owner_id = $ownerId::uuid)
    OR s.id = $snapshotId::uuid)
  ORDER BY r.snapshot_id, r."position";`;

const getAuthorityFilings = sql<IGetAuthorityFilingsQuery>`
  SELECT r.id, r.snapshot_id, r.form, r.period_from, r.period_to, r.tax_year, r.required, r.filed,
    r.transmitted_at, r.filed_at, r.version, r.assessment_type, r.days_late, r.figures,
    r.amount_due, r.reference, r.filing_key
  FROM accounter_schema.authority_filings r
  JOIN accounter_schema.authority_snapshots s ON s.id = r.snapshot_id
  WHERE (($snapshotId::uuid IS NULL AND s.status = 'CONFIRMED' AND s.owner_id = $ownerId::uuid)
    OR s.id = $snapshotId::uuid)
  ORDER BY r.snapshot_id, r."position";`;

const getAuthorityNotices = sql<IGetAuthorityNoticesQuery>`
  SELECT r.id, r.snapshot_id, r.notice_type, r.period, r.tax_year, r.amount, r.state, r.issued_at,
    r.due_at, r.reference, r.details, r.fingerprint
  FROM accounter_schema.authority_notices r
  JOIN accounter_schema.authority_snapshots s ON s.id = r.snapshot_id
  WHERE (($snapshotId::uuid IS NULL AND s.status = 'CONFIRMED' AND s.owner_id = $ownerId::uuid)
    OR s.id = $snapshotId::uuid)
  ORDER BY r.snapshot_id, r."position";`;

const getAuthorityFacts = sql<IGetAuthorityFactsQuery>`
  SELECT r.id, r.snapshot_id, r.key, r.value, r.valid_from
  FROM accounter_schema.authority_facts r
  JOIN accounter_schema.authority_snapshots s ON s.id = r.snapshot_id
  WHERE (($snapshotId::uuid IS NULL AND s.status = 'CONFIRMED' AND s.owner_id = $ownerId::uuid)
    OR s.id = $snapshotId::uuid)
  ORDER BY r.snapshot_id, r."position";`;

const insertAuthorityBalanceLines = sql<IInsertAuthorityBalanceLinesQuery>`
  INSERT INTO accounter_schema.authority_balance_lines (
    owner_id, snapshot_id, "position", tax_year, topic_code, topic_label, charge,
    interest_and_linkage, fines, reliefs, payments, balance
  )
  SELECT $ownerId!, $snapshotId!, r."position", r.tax_year, r.topic_code, r.topic_label, r.charge,
    r.interest_and_linkage, r.fines, r.reliefs, r.payments, r.balance
  FROM jsonb_to_recordset($rows!::jsonb) AS r(
    "position" int, tax_year int, topic_code text, topic_label text, charge numeric,
    interest_and_linkage numeric, fines numeric, reliefs numeric, payments numeric, balance numeric
  );`;

const insertAuthorityEvents = sql<IInsertAuthorityEventsQuery>`
  INSERT INTO accounter_schema.authority_events (
    owner_id, snapshot_id, "position", registration_date, value_date, period, tax_year,
    topic_code, topic_label, event_code, event_label, meaning, amount, reference, details,
    fingerprint
  )
  SELECT $ownerId!, $snapshotId!, r."position", r.registration_date, r.value_date, r.period,
    r.tax_year, r.topic_code, r.topic_label, r.event_code, r.event_label, r.meaning, r.amount,
    r.reference, r.details, r.fingerprint
  FROM jsonb_to_recordset($rows!::jsonb) AS r(
    "position" int, registration_date date, value_date date, period text, tax_year int,
    topic_code text, topic_label text, event_code text, event_label text, meaning text,
    amount numeric, reference text, details jsonb, fingerprint text
  );`;

const insertAuthorityFilings = sql<IInsertAuthorityFilingsQuery>`
  INSERT INTO accounter_schema.authority_filings (
    owner_id, snapshot_id, "position", form, period_from, period_to, tax_year, required, filed,
    transmitted_at, filed_at, version, assessment_type, days_late, figures, amount_due, reference,
    filing_key
  )
  SELECT $ownerId!, $snapshotId!, r."position", r.form, r.period_from, r.period_to, r.tax_year,
    r.required, r.filed, r.transmitted_at, r.filed_at, r.version, r.assessment_type, r.days_late,
    r.figures, r.amount_due, r.reference, r.filing_key
  FROM jsonb_to_recordset($rows!::jsonb) AS r(
    "position" int, form text, period_from date, period_to date, tax_year int, required boolean,
    filed boolean, transmitted_at date, filed_at date, version text, assessment_type text,
    days_late int, figures jsonb, amount_due numeric, reference text, filing_key text
  );`;

const insertAuthorityNotices = sql<IInsertAuthorityNoticesQuery>`
  INSERT INTO accounter_schema.authority_notices (
    owner_id, snapshot_id, "position", notice_type, period, tax_year, amount, state, issued_at,
    due_at, reference, details, fingerprint
  )
  SELECT $ownerId!, $snapshotId!, r."position", r.notice_type, r.period, r.tax_year, r.amount,
    r.state, r.issued_at, r.due_at, r.reference, r.details, r.fingerprint
  FROM jsonb_to_recordset($rows!::jsonb) AS r(
    "position" int, notice_type text, period text, tax_year int, amount numeric, state text,
    issued_at date, due_at date, reference text, details jsonb, fingerprint text
  );`;

const insertAuthorityFacts = sql<IInsertAuthorityFactsQuery>`
  INSERT INTO accounter_schema.authority_facts (
    owner_id, snapshot_id, "position", key, value, valid_from
  )
  SELECT $ownerId!, $snapshotId!, r."position", r.key, r.value, r.valid_from
  FROM jsonb_to_recordset($rows!::jsonb) AS r(
    "position" int, key text, value text, valid_from date
  );`;

const insertAuthoritySnapshotFile = sql<IInsertAuthoritySnapshotFileQuery>`
  INSERT INTO accounter_schema.authority_snapshot_files (
    owner_id, snapshot_id, file_name, mime_type, content, created_by
  )
  VALUES ($ownerId!, $snapshotId!, $fileName!, $mimeType!, decode($contentBase64!, 'base64'), $userId)
  RETURNING id;`;

const getAuthoritySnapshotFiles = sql<IGetAuthoritySnapshotFilesQuery>`
  SELECT id, snapshot_id, file_name, mime_type, octet_length(content) AS "size_bytes!", created_at
  FROM accounter_schema.authority_snapshot_files
  WHERE ($ownerId::uuid IS NULL OR owner_id = $ownerId::uuid)
    AND ($snapshotId::uuid IS NULL OR snapshot_id = $snapshotId::uuid)
  ORDER BY created_at;`;

const getAuthoritySnapshotFileContent = sql<IGetAuthoritySnapshotFileContentQuery>`
  SELECT id, owner_id, snapshot_id, file_name, mime_type, encode(content, 'base64') AS "content_base64!"
  FROM accounter_schema.authority_snapshot_files
  WHERE id = $id!;`;

const getAuthorityResolutions = sql<IGetAuthorityResolutionsQuery>`
  SELECT account_id, subject_key, kind, note, authority_value, books_value, difference, charge_id,
    resolved_by, resolved_at
  FROM accounter_schema.authority_difference_resolutions
  WHERE owner_id = $ownerId!;`;

const upsertAuthorityResolution = sql<IUpsertAuthorityResolutionQuery>`
  INSERT INTO accounter_schema.authority_difference_resolutions (
    owner_id, account_id, subject_key, kind, note, authority_value, books_value, difference,
    charge_id, resolved_by, resolved_at
  )
  VALUES (
    $ownerId!, $accountId!, $subjectKey!, $kind!, $note!, $authorityValue, $booksValue,
    $difference, $chargeId, $resolvedBy, now()
  )
  ON CONFLICT (account_id, subject_key) DO UPDATE SET
    kind = EXCLUDED.kind,
    note = EXCLUDED.note,
    authority_value = EXCLUDED.authority_value,
    books_value = EXCLUDED.books_value,
    difference = EXCLUDED.difference,
    charge_id = EXCLUDED.charge_id,
    resolved_by = EXCLUDED.resolved_by,
    resolved_at = EXCLUDED.resolved_at
  RETURNING account_id, subject_key, kind, note, authority_value, books_value, difference,
    charge_id, resolved_by, resolved_at;`;

const deleteAuthorityResolution = sql<IDeleteAuthorityResolutionQuery>`
  DELETE FROM accounter_schema.authority_difference_resolutions
  WHERE account_id = $accountId! AND subject_key = $subjectKey! AND owner_id = $ownerId!
  RETURNING subject_key;`;

// Money that moved between the bank and the given counterparties, in shekels
const getAuthorityBankMovements = sql<IGetAuthorityBankMovementsQuery>`
  SELECT id, charge_id, business_id, amount, source_description,
    COALESCE(debit_date_override, debit_date, event_date) AS "date!"
  FROM accounter_schema.transactions
  WHERE owner_id = $ownerId!
    AND business_id IN $$businessIds
    AND currency = 'ILS'
    AND COALESCE(debit_date_override, debit_date, event_date) BETWEEN $fromDate! AND $toDate!
  ORDER BY 6, id;`;

type Queryable = Parameters<typeof getAuthorityAccounts.run>[1];

export interface AuthorityAccountRecord {
  id: string;
  ownerId: string;
  kind: AuthorityAccountKind;
  fileNumber: string | null;
  reportingFrequency: ReportingFrequency | null;
  note: string | null;
}

export type AuthorityCaptureMethod = 'TYPED' | 'DOCUMENT_READING' | 'FILE_IMPORT' | 'API';

export interface AuthoritySnapshotRecord extends SnapshotInfo {
  ownerId: string;
  periodFrom: string | null;
  periodTo: string | null;
  captureMethod: AuthorityCaptureMethod;
  printedTotals: PrintedTotals | null;
  note: string | null;
  capturedBy: string | null;
  confirmedBy: string | null;
  replacedBy: string | null;
}

export interface AuthoritySnapshotFileRecord {
  id: string;
  snapshotId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
}

export interface StoredRows {
  balanceLines: StoredBalanceLine[];
  events: StoredEvent[];
  filings: StoredFiling[];
  notices: StoredNotice[];
  facts: StoredFact[];
}

/** Everything the authorities hold about one business, as far as it was confirmed. */
export interface OwnerAuthorityRecords extends StoredRows {
  ownerId: string;
  accounts: AuthorityAccountRecord[];
  /** every snapshot of the business, drafts and replaced ones included */
  snapshots: AuthoritySnapshotRecord[];
  files: AuthoritySnapshotFileRecord[];
  /** by account id, then by subject key */
  resolutions: Map<string, Map<string, StoredResolution>>;
}

export interface BankMovementRecord {
  id: string;
  chargeId: string | null;
  businessId: string | null;
  date: string;
  amount: number;
  description: string | null;
}

export interface NewSnapshot {
  ownerId: string;
  accountId: string;
  viewKey: string;
  captureMethod: AuthorityCaptureMethod;
  note: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  userId: string | null;
  rows: SnapshotRows;
  file?: { name: string; mimeType: string; contentBase64: string } | null;
}

const amount = (value: string | null): number | null => (value == null ? null : Number(value));

const toAccount = (row: IGetAuthorityAccountsResult): AuthorityAccountRecord => ({
  id: row.id,
  ownerId: row.owner_id,
  kind: row.kind as AuthorityAccountKind,
  fileNumber: row.file_number,
  reportingFrequency: row.reporting_frequency as ReportingFrequency | null,
  note: row.note,
});

function toPrintedTotals(value: unknown): PrintedTotals | null {
  if (!value || typeof value !== 'object') return null;
  const { balance, openingBalance } = value as Record<string, unknown>;
  const number = (candidate: unknown): number | null =>
    typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
  return { balance: number(balance), openingBalance: number(openingBalance) };
}

const toSnapshot = (row: IGetAuthoritySnapshotsResult): AuthoritySnapshotRecord => ({
  id: row.id,
  ownerId: row.owner_id,
  accountId: row.account_id,
  viewKey: row.view_key,
  asOfDate: row.as_of_date,
  periodFrom: row.period_from,
  periodTo: row.period_to,
  captureMethod: row.capture_method as AuthorityCaptureMethod,
  status: row.status as AuthoritySnapshotStatus,
  printedTotals: toPrintedTotals(row.printed_totals),
  note: row.note,
  capturedBy: row.captured_by,
  confirmedBy: row.confirmed_by,
  confirmedAt: row.confirmed_at,
  replacedBy: row.replaced_by,
  createdAt: row.created_at,
});

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toFigures(value: unknown): Record<string, number> {
  const figures: Record<string, number> = {};
  for (const [name, figure] of Object.entries(toRecord(value) ?? {})) {
    if (typeof figure === 'number' && Number.isFinite(figure)) figures[name] = figure;
  }
  return figures;
}

async function readRows(
  db: Queryable,
  filter: { ownerId: string | null; snapshotId: string | null },
): Promise<StoredRows> {
  // One after the other: a connection runs one statement at a time, and `db` may be a bare one.
  const balanceLines = await getAuthorityBalanceLines.run(filter, db);
  const events = await getAuthorityEvents.run(filter, db);
  const filings = await getAuthorityFilings.run(filter, db);
  const notices = await getAuthorityNotices.run(filter, db);
  const facts = await getAuthorityFacts.run(filter, db);
  return {
    balanceLines: balanceLines.map(row => ({
      id: row.id,
      snapshotId: row.snapshot_id,
      taxYear: row.tax_year,
      topicCode: row.topic_code,
      topicLabel: row.topic_label,
      charge: amount(row.charge),
      interestAndLinkage: amount(row.interest_and_linkage),
      fines: amount(row.fines),
      reliefs: amount(row.reliefs),
      payments: amount(row.payments),
      balance: Number(row.balance),
    })),
    events: events.map(row => ({
      id: row.id,
      snapshotId: row.snapshot_id,
      registrationDate: row.registration_date,
      valueDate: row.value_date,
      period: row.period,
      taxYear: row.tax_year,
      topicCode: row.topic_code,
      topicLabel: row.topic_label,
      eventCode: row.event_code,
      eventLabel: row.event_label,
      meaning: row.meaning as AuthorityEventMeaning,
      amount: Number(row.amount),
      reference: row.reference,
      details: toRecord(row.details),
      fingerprint: row.fingerprint,
    })),
    filings: filings.map(row => ({
      id: row.id,
      snapshotId: row.snapshot_id,
      form: row.form,
      periodFrom: row.period_from,
      periodTo: row.period_to,
      taxYear: row.tax_year,
      required: row.required,
      filed: row.filed,
      transmittedAt: row.transmitted_at,
      filedAt: row.filed_at,
      version: row.version as AuthorityFilingVersion,
      assessmentType: row.assessment_type,
      daysLate: row.days_late,
      figures: toFigures(row.figures),
      amountDue: amount(row.amount_due),
      reference: row.reference,
      filingKey: row.filing_key,
    })),
    notices: notices.map(row => ({
      id: row.id,
      snapshotId: row.snapshot_id,
      noticeType: row.notice_type,
      period: row.period,
      taxYear: row.tax_year,
      amount: amount(row.amount),
      state: row.state,
      issuedAt: row.issued_at,
      dueAt: row.due_at,
      reference: row.reference,
      details: toRecord(row.details),
      fingerprint: row.fingerprint,
    })),
    facts: facts.map(row => ({
      id: row.id,
      snapshotId: row.snapshot_id,
      key: row.key,
      value: row.value,
      validFrom: row.valid_from,
    })),
  };
}

/** Writes the rows of a snapshot. The fingerprints and filing keys are worked out here. */
async function writeRows(
  db: Queryable,
  ownerId: string,
  snapshotId: string,
  rows: SnapshotRows,
): Promise<void> {
  const target = { ownerId, snapshotId };
  if (rows.balanceLines.length) {
    await insertAuthorityBalanceLines.run(
      {
        ...target,
        rows: JSON.stringify(
          rows.balanceLines.map((line, position) => ({
            position,
            tax_year: line.taxYear,
            topic_code: line.topicCode,
            topic_label: line.topicLabel,
            charge: line.charge,
            interest_and_linkage: line.interestAndLinkage,
            fines: line.fines,
            reliefs: line.reliefs,
            payments: line.payments,
            balance: line.balance,
          })),
        ),
      },
      db,
    );
  }
  if (rows.events.length) {
    const fingerprints = eventFingerprints(rows.events);
    await insertAuthorityEvents.run(
      {
        ...target,
        rows: JSON.stringify(
          rows.events.map((event, position) => ({
            position,
            registration_date: event.registrationDate,
            value_date: event.valueDate,
            period: event.period,
            tax_year: event.taxYear,
            topic_code: event.topicCode,
            topic_label: event.topicLabel,
            event_code: event.eventCode,
            event_label: event.eventLabel,
            meaning: event.meaning,
            amount: event.amount,
            reference: event.reference,
            details: event.details,
            fingerprint: fingerprints[position],
          })),
        ),
      },
      db,
    );
  }
  if (rows.filings.length) {
    await insertAuthorityFilings.run(
      {
        ...target,
        rows: JSON.stringify(
          rows.filings.map((filing, position) => ({
            position,
            form: filing.form,
            period_from: filing.periodFrom,
            period_to: filing.periodTo,
            tax_year: filing.taxYear,
            required: filing.required,
            filed: filing.filed,
            transmitted_at: filing.transmittedAt,
            filed_at: filing.filedAt,
            version: filing.version,
            assessment_type: filing.assessmentType,
            days_late: filing.daysLate,
            figures: filing.figures,
            amount_due: filing.amountDue,
            reference: filing.reference,
            filing_key: filingKey(filing),
          })),
        ),
      },
      db,
    );
  }
  if (rows.notices.length) {
    const fingerprints = noticeFingerprints(rows.notices);
    await insertAuthorityNotices.run(
      {
        ...target,
        rows: JSON.stringify(
          rows.notices.map((notice, position) => ({
            position,
            notice_type: notice.noticeType,
            period: notice.period,
            tax_year: notice.taxYear,
            amount: notice.amount,
            state: notice.state,
            issued_at: notice.issuedAt,
            due_at: notice.dueAt,
            reference: notice.reference,
            details: notice.details,
            fingerprint: fingerprints[position],
          })),
        ),
      },
      db,
    );
  }
  if (rows.facts.length) {
    await insertAuthorityFacts.run(
      {
        ...target,
        rows: JSON.stringify(
          rows.facts.map((fact, position) => ({
            position,
            key: fact.key.trim(),
            value: fact.value,
            valid_from: fact.validFrom,
          })),
        ),
      },
      db,
    );
  }
}

const printedTotalsJson = (totals: PrintedTotals | null): string | null =>
  totals && (totals.balance != null || totals.openingBalance != null)
    ? JSON.stringify({
        balance: totals.balance ?? null,
        openingBalance: totals.openingBalance ?? null,
      })
    : null;

/**
 * Stores a snapshot with its rows, on a connection the caller opened a transaction on. Used by
 * the provider below and by the Companies Registrar job, which has no request behind it.
 */
export async function writeSnapshot(
  db: Queryable,
  snapshot: NewSnapshot,
  status: 'DRAFT' | 'CONFIRMED' = 'DRAFT',
): Promise<AuthoritySnapshotRecord> {
  const [row] = await insertAuthoritySnapshot.run(
    {
      ownerId: snapshot.ownerId,
      accountId: snapshot.accountId,
      viewKey: snapshot.viewKey,
      asOfDate: snapshot.rows.asOfDate as TimelessDateString,
      periodFrom: snapshot.periodFrom as TimelessDateString | null,
      periodTo: snapshot.periodTo as TimelessDateString | null,
      captureMethod: snapshot.captureMethod,
      status,
      printedTotals: printedTotalsJson(snapshot.rows.printedTotals),
      note: snapshot.note,
      capturedBy: snapshot.userId,
      confirmedBy: status === 'CONFIRMED' ? snapshot.userId : null,
      confirmedAt: status === 'CONFIRMED' ? new Date() : null,
    },
    db,
  );
  await writeRows(db, snapshot.ownerId, row.id, snapshot.rows);
  if (snapshot.file) {
    await insertAuthoritySnapshotFile.run(
      {
        ownerId: snapshot.ownerId,
        snapshotId: row.id,
        fileName: snapshot.file.name,
        mimeType: snapshot.file.mimeType,
        contentBase64: snapshot.file.contentBase64,
        userId: snapshot.userId,
      },
      db,
    );
  }
  return toSnapshot(row);
}

/**
 * After a snapshot of a view that shows a state was confirmed: the newest confirmed snapshot of
 * the view stands, and the others are marked as replaced by it.
 */
export async function replaceOlderSnapshots(
  db: Queryable,
  confirmed: AuthoritySnapshotRecord,
): Promise<void> {
  if (getAuthorityView(confirmed.viewKey).mode !== 'STATE') return;
  const all = (await getAuthoritySnapshots.run({ ownerId: confirmed.ownerId, id: null }, db))
    .map(toSnapshot)
    .filter(
      snapshot =>
        snapshot.accountId === confirmed.accountId &&
        snapshot.viewKey === confirmed.viewKey &&
        snapshot.status === 'CONFIRMED',
    );
  const standing = standingSnapshot(all);
  const replaced = all.filter(snapshot => snapshot.id !== standing?.id).map(({ id }) => id);
  if (standing && replaced.length) {
    await setAuthoritySnapshotStatus.run(
      {
        ids: replaced,
        status: 'REPLACED',
        confirmedBy: null,
        confirmedAt: null,
        replacedBy: standing.id,
      },
      db,
    );
  }
}

/** The account of a kind of a business, created when the business has none yet. */
export async function ensureAccount(
  db: Queryable,
  ownerId: string,
  kind: AuthorityAccountKind,
): Promise<AuthorityAccountRecord> {
  const [row] = await ensureAuthorityAccount.run({ ownerId, kind }, db);
  return toAccount(row);
}

/** The rows of every confirmed snapshot of a business, read on the given connection. */
export async function readOwnerRecords(
  db: Queryable,
  ownerId: string,
): Promise<OwnerAuthorityRecords> {
  const accounts = await getAuthorityAccounts.run({ ownerId, id: null }, db);
  const snapshots = await getAuthoritySnapshots.run({ ownerId, id: null }, db);
  const files = await getAuthoritySnapshotFiles.run({ ownerId, snapshotId: null }, db);
  const resolutionRows = await getAuthorityResolutions.run({ ownerId }, db);
  const rows = await readRows(db, { ownerId, snapshotId: null });
  const resolutions = new Map<string, Map<string, StoredResolution>>();
  for (const row of resolutionRows) {
    const ofAccount = resolutions.get(row.account_id) ?? new Map<string, StoredResolution>();
    resolutions.set(row.account_id, ofAccount);
    ofAccount.set(row.subject_key, {
      subjectKey: row.subject_key,
      kind: row.kind as AuthorityResolutionKind,
      note: row.note,
      authorityValue: row.authority_value,
      booksValue: row.books_value,
      difference: amount(row.difference),
      chargeId: row.charge_id,
      resolvedBy: row.resolved_by,
      resolvedAt: row.resolved_at,
    });
  }
  return {
    ownerId,
    accounts: accounts.map(toAccount),
    snapshots: snapshots.map(toSnapshot),
    files: files.map(file => ({
      id: file.id,
      snapshotId: file.snapshot_id,
      fileName: file.file_name,
      mimeType: file.mime_type,
      sizeBytes: file.size_bytes,
      createdAt: file.created_at,
    })),
    resolutions,
    ...rows,
  };
}

function refuse(message: string, code = 'BAD_USER_INPUT'): never {
  throw new GraphQLError(message, { extensions: { code } });
}

/**
 * What the authorities hold about a business: its files at them, the snapshots of what they
 * showed, and what was decided about the differences. Access is the caller's to check
 * (`resolveReportOwner`); row-level security keeps every query within the request's businesses.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AuthorityRecordsProvider {
  private ownerRecords = new Map<string, Promise<OwnerAuthorityRecords>>();
  private snapshotRows = new Map<string, Promise<StoredRows>>();

  constructor(private db: TenantAwareDBClient) {}

  /** Everything confirmed about a business. Read once per request. */
  public getOwnerRecords(ownerId: string): Promise<OwnerAuthorityRecords> {
    let records = this.ownerRecords.get(ownerId);
    if (!records) {
      records = readOwnerRecords(this.db, ownerId);
      this.ownerRecords.set(ownerId, records);
      // A failed read is not kept: the next one tries again.
      records.catch(() => this.ownerRecords.delete(ownerId));
    }
    return records;
  }

  /** A write forgets what the request read. */
  public clear(): void {
    this.ownerRecords.clear();
    this.snapshotRows.clear();
  }

  public async getAccountById(id: string): Promise<AuthorityAccountRecord | null> {
    const [row] = await getAuthorityAccounts.run({ ownerId: null, id }, this.db);
    return row ? toAccount(row) : null;
  }

  public async getAccountsInScope(): Promise<AuthorityAccountRecord[]> {
    const rows = await getAuthorityAccounts.run({ ownerId: null, id: null }, this.db);
    return rows.map(toAccount);
  }

  public async ensureAccount(
    ownerId: string,
    kind: AuthorityAccountKind,
    client?: PoolClient,
  ): Promise<AuthorityAccountRecord> {
    const account = await ensureAccount(client ?? this.db, ownerId, kind);
    this.clear();
    return account;
  }

  public async updateAccount(
    account: AuthorityAccountRecord,
    client?: PoolClient,
  ): Promise<AuthorityAccountRecord> {
    const [row] = await updateAuthorityAccount.run(
      {
        id: account.id,
        ownerId: account.ownerId,
        fileNumber: account.fileNumber,
        reportingFrequency: account.reportingFrequency,
        note: account.note,
      },
      client ?? this.db,
    );
    this.clear();
    if (!row) refuse('This file at the authority was not found.', 'NOT_FOUND');
    return toAccount(row);
  }

  public async getSnapshotById(id: string): Promise<AuthoritySnapshotRecord | null> {
    const [row] = await getAuthoritySnapshots.run({ ownerId: null, id }, this.db);
    return row ? toSnapshot(row) : null;
  }

  /** The rows of one snapshot, whatever its status. Read once per request. */
  public getSnapshotRows(snapshot: AuthoritySnapshotRecord): Promise<StoredRows> {
    let rows = this.snapshotRows.get(snapshot.id);
    if (!rows) {
      rows =
        snapshot.status === 'CONFIRMED'
          ? // The rows of every confirmed snapshot of the business are read together.
            this.getOwnerRecords(snapshot.ownerId).then(records => ({
              balanceLines: records.balanceLines.filter(row => row.snapshotId === snapshot.id),
              events: records.events.filter(row => row.snapshotId === snapshot.id),
              filings: records.filings.filter(row => row.snapshotId === snapshot.id),
              notices: records.notices.filter(row => row.snapshotId === snapshot.id),
              facts: records.facts.filter(row => row.snapshotId === snapshot.id),
            }))
          : readRows(this.db, { ownerId: null, snapshotId: snapshot.id });
      this.snapshotRows.set(snapshot.id, rows);
      rows.catch(() => this.snapshotRows.delete(snapshot.id));
    }
    return rows;
  }

  public async getSnapshotFiles(
    snapshot: AuthoritySnapshotRecord,
  ): Promise<AuthoritySnapshotFileRecord[]> {
    const records = await this.getOwnerRecords(snapshot.ownerId);
    return records.files.filter(file => file.snapshotId === snapshot.id);
  }

  public async getSnapshotFileContent(id: string): Promise<{
    id: string;
    ownerId: string;
    snapshotId: string;
    fileName: string;
    mimeType: string;
    contentBase64: string;
  } | null> {
    const [file] = await getAuthoritySnapshotFileContent.run({ id }, this.db);
    return file
      ? {
          id: file.id,
          ownerId: file.owner_id,
          snapshotId: file.snapshot_id,
          fileName: file.file_name,
          mimeType: file.mime_type,
          contentBase64: file.content_base64,
        }
      : null;
  }

  /** Runs writes of this module in one transaction, and forgets what the request read. */
  public async inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(fn);
    } finally {
      this.clear();
    }
  }

  /** Replaces the rows and the header of a draft. A confirmed snapshot never changes. */
  public async replaceDraftRows(
    snapshotId: string,
    update: { periodFrom: string | null; periodTo: string | null; note: string | null },
    rows: SnapshotRows,
  ): Promise<AuthoritySnapshotRecord> {
    const updated = await this.db.transaction(async client => {
      const [row] = await getAuthoritySnapshotForUpdate.run({ id: snapshotId }, client);
      if (!row) refuse('This snapshot was not found.', 'NOT_FOUND');
      if (row.status !== 'DRAFT') {
        refuse(
          'This snapshot was already confirmed and cannot be changed. Load a new snapshot instead.',
        );
      }
      await deleteAuthoritySnapshotRows.run({ snapshotId }, client);
      await updateAuthoritySnapshotHeader.run(
        {
          id: snapshotId,
          asOfDate: rows.asOfDate as TimelessDateString,
          periodFrom: update.periodFrom as TimelessDateString | null,
          periodTo: update.periodTo as TimelessDateString | null,
          printedTotals: printedTotalsJson(rows.printedTotals),
          note: update.note,
        },
        client,
      );
      await writeRows(client, row.owner_id, snapshotId, rows);
      const [fresh] = await getAuthoritySnapshotForUpdate.run({ id: snapshotId }, client);
      return toSnapshot(fresh);
    });
    this.clear();
    return updated;
  }

  /** The check of a stored snapshot, run over its rows as they are now. */
  public async checkStoredSnapshot(snapshot: AuthoritySnapshotRecord): Promise<SnapshotCheck> {
    const rows = await this.getSnapshotRows(snapshot);
    return checkSnapshot(snapshot.viewKey, {
      asOfDate: snapshot.asOfDate,
      printedTotals: snapshot.printedTotals,
      ...rows,
    });
  }

  /**
   * Confirms a draft: its rows start to count. Refused while the rows do not pass the check of
   * their view. A confirmed snapshot of a view that shows a state replaces the one before it.
   */
  public async confirmSnapshot(
    snapshotId: string,
    userId: string | null,
  ): Promise<AuthoritySnapshotRecord> {
    const confirmed = await this.db.transaction(async client => {
      const [row] = await getAuthoritySnapshotForUpdate.run({ id: snapshotId }, client);
      if (!row) refuse('This snapshot was not found.', 'NOT_FOUND');
      if (row.status !== 'DRAFT') refuse('This snapshot was already confirmed.');
      const snapshot = toSnapshot(row);
      const rows = await readRows(client, { ownerId: null, snapshotId });
      const check = checkSnapshot(snapshot.viewKey, {
        asOfDate: snapshot.asOfDate,
        printedTotals: snapshot.printedTotals,
        ...rows,
      });
      if (!check.passed) {
        refuse(
          `This snapshot cannot be confirmed until its rows pass the check: ${check.issues[0].message}`,
        );
      }
      await setAuthoritySnapshotStatus.run(
        {
          ids: [snapshotId],
          status: 'CONFIRMED',
          confirmedBy: userId,
          confirmedAt: new Date(),
          replacedBy: null,
        },
        client,
      );
      const confirmedSnapshot: AuthoritySnapshotRecord = {
        ...snapshot,
        status: 'CONFIRMED',
        confirmedBy: userId,
        confirmedAt: new Date(),
      };
      await replaceOlderSnapshots(client, confirmedSnapshot);
      const [fresh] = await getAuthoritySnapshotForUpdate.run({ id: snapshotId }, client);
      return toSnapshot(fresh);
    });
    this.clear();
    return confirmed;
  }

  /** Removes a draft with its rows and file. A confirmed snapshot is kept for good. */
  public async discardDraft(snapshotId: string): Promise<boolean> {
    const deleted = await deleteAuthoritySnapshot.run({ id: snapshotId }, this.db);
    this.clear();
    return deleted.length > 0;
  }

  public async saveResolution(
    resolution: {
      ownerId: string;
      accountId: string;
      subjectKey: string;
      kind: AuthorityResolutionKind;
      note: string;
      authorityValue: string | null;
      booksValue: string | null;
      difference: number | null;
      chargeId: string | null;
      resolvedBy: string | null;
    },
    client?: PoolClient,
  ): Promise<StoredResolution> {
    const [row] = await upsertAuthorityResolution.run(
      {
        ...resolution,
        difference: resolution.difference == null ? null : resolution.difference.toFixed(2),
      },
      client ?? this.db,
    );
    this.clear();
    return {
      subjectKey: row.subject_key,
      kind: row.kind as AuthorityResolutionKind,
      note: row.note,
      authorityValue: row.authority_value,
      booksValue: row.books_value,
      difference: amount(row.difference),
      chargeId: row.charge_id,
      resolvedBy: row.resolved_by,
      resolvedAt: row.resolved_at,
    };
  }

  public async deleteResolution(
    ownerId: string,
    accountId: string,
    subjectKey: string,
    client?: PoolClient,
  ): Promise<boolean> {
    const deleted = await deleteAuthorityResolution.run(
      { ownerId, accountId, subjectKey },
      client ?? this.db,
    );
    this.clear();
    return deleted.length > 0;
  }

  /** Shekel movements between the bank and the given counterparties, by the day they cleared. */
  public async getBankMovements(
    ownerId: string,
    businessIds: readonly string[],
    fromDate: string,
    toDate: string,
  ): Promise<BankMovementRecord[]> {
    if (!businessIds.length) return [];
    const rows = await getAuthorityBankMovements.run(
      {
        ownerId,
        businessIds: [...businessIds],
        fromDate: fromDate as TimelessDateString,
        toDate: toDate as TimelessDateString,
      },
      this.db,
    );
    return rows.map(row => ({
      id: row.id,
      chargeId: row.charge_id,
      businessId: row.business_id,
      date: row.date,
      amount: Number(row.amount),
      description: row.source_description,
    }));
  }
}
