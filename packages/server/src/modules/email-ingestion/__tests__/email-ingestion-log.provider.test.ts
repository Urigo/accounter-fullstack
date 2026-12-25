import { describe, expect, it, vi } from 'vitest';
import type { DBProvider } from '../../app-providers/db.provider.js';
import type { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { IngestOutcome } from '../contracts.js';
import {
  EMAIL_INGESTION_LOG_RETENTION_DAYS,
  parseEmailTreatmentSummary,
} from '../helpers/email-ingestion-log.helper.js';
import { EmailIngestionLogWriterProvider } from '../providers/email-ingestion-log-writer.provider.js';
import { EmailIngestionLogProvider } from '../providers/email-ingestion-log.provider.js';

type Call = { text: string; params: unknown[] };

function isControlStatement(text: string): boolean {
  return (
    text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK' || text.includes('set_config')
  );
}

/**
 * A pool whose connected client records every data statement. Control statements (BEGIN,
 * set_config, COMMIT, ROLLBACK) are answered without being recorded.
 */
function makeDbProvider(
  impl: (text: string) => { rows: Record<string, unknown>[] } = () => ({ rows: [{ id: 'row' }] }),
) {
  const calls: Call[] = [];
  const control: string[] = [];
  const query = vi.fn().mockImplementation((text: unknown, params?: unknown[]) => {
    const sqlText = typeof text === 'string' ? text : '';
    if (isControlStatement(sqlText)) {
      control.push(sqlText);
      return { rows: [], rowCount: 0 };
    }
    calls.push({ text: sqlText, params: params ?? [] });
    const result = impl(sqlText);
    return { ...result, rowCount: result.rows.length };
  });
  const dbProvider = {
    pool: {
      query,
      connect: vi.fn(done => done(undefined, { query, release: vi.fn(), on: vi.fn(), off: vi.fn() })),
    },
  } as unknown as DBProvider;
  return { dbProvider, calls, control };
}

const TENANT_ID = '00000000-0000-0000-0000-00000000000a';

describe('EmailIngestionLogWriterProvider.recordControl', () => {
  it('upserts the row and prunes rows past retention, on a client pinned to the tenant', async () => {
    const { dbProvider, calls, control } = makeDbProvider();
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    const ok = await writer.recordControl({
      tenantId: TENANT_ID,
      correlationId: 'corr-1',
      grantJti: 'jti-1',
      messageId: '<m1@example.com>',
      receivedAt: '2026-12-01T10:00:00.000Z',
      fromAddress: ' supplier@example.com ',
      fromName: 'Supplier Ltd',
      subject: 'Invoice 1001',
      classification: 'FORWARDED',
      businessId: 'business-1',
    });

    expect(ok).toBe(true);
    expect(control).toContain('BEGIN');
    expect(control.some(text => text.includes('set_config'))).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0].text).toContain('INSERT INTO accounter_schema.email_ingestion_log');
    expect(calls[0].text).toContain('ON CONFLICT (owner_id, correlation_id)');
    expect(calls[0].params).toEqual(
      expect.arrayContaining([
        TENANT_ID,
        'corr-1',
        'jti-1',
        '<m1@example.com>',
        'supplier@example.com',
        'Supplier Ltd',
        'Invoice 1001',
        'FORWARDED',
        'business-1',
      ]),
    );
    const receivedAt = calls[0].params.find(value => value instanceof Date) as Date;
    expect(receivedAt.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(calls[1].text).toContain('DELETE FROM accounter_schema.email_ingestion_log');
    expect(calls[1].params).toEqual([TENANT_ID, EMAIL_INGESTION_LOG_RETENTION_DAYS]);
  });

  it('uses the server time for a missing or invalid receivedAt and caps long headers', async () => {
    const { dbProvider, calls } = makeDbProvider();
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    await writer.recordControl({
      tenantId: TENANT_ID,
      grantJti: 'jti-1',
      messageId: 'm',
      receivedAt: 'not a date',
      subject: 'x'.repeat(2000),
    });

    const receivedAt = calls[0].params.find(value => value instanceof Date) as Date;
    expect(Math.abs(receivedAt.getTime() - Date.now())).toBeLessThan(5000);
    expect(calls[0].params).toContain('x'.repeat(500));
    expect(calls[0].params).not.toContain('x'.repeat(2000));
  });

  it('never throws: a failed write resolves to false', async () => {
    const { dbProvider } = makeDbProvider(() => {
      throw new Error('relation does not exist');
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    await expect(
      writer.recordControl({ tenantId: TENANT_ID, grantJti: 'jti', messageId: 'm' }),
    ).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('EmailIngestionLogWriterProvider.recordIngest', () => {
  it('records the outcome, document count, charge candidate and parsed treatment by grant', async () => {
    const { dbProvider, calls } = makeDbProvider();
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    const ok = await writer.recordIngest({
      tenantId: TENANT_ID,
      grantJti: 'jti-1',
      outcome: IngestOutcome.INSERTED,
      documentCount: 2,
      chargeCandidateId: 'charge-1',
      treatment: { body: 'RENDERED', attachments: { kept: 1, dropped: 0 } },
    });

    expect(ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain('UPDATE accounter_schema.email_ingestion_log');
    expect(calls[0].text).toContain('grant_jti =');
    expect(calls[0].params).toEqual(
      expect.arrayContaining([TENANT_ID, 'jti-1', 'inserted', 2, 'charge-1']),
    );
    expect(calls[0].params).toContainEqual({
      body: 'RENDERED',
      attachments: { kept: 1, dropped: 0, droppedTypes: null, skippedTypes: null },
      internalLinks: null,
    });
  });

  it('records SERVER_ERROR when ingest threw, and drops a malformed treatment', async () => {
    const { dbProvider, calls } = makeDbProvider();
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    await writer.recordIngest({
      tenantId: TENANT_ID,
      grantJti: 'jti-1',
      outcome: null,
      documentCount: 0,
      treatment: { body: 'SOMETHING_ELSE' },
    });

    expect(calls[0].params).toContain('SERVER_ERROR');
    expect(calls[0].params).not.toContainEqual(expect.objectContaining({ body: 'SOMETHING_ELSE' }));
  });

  it('resolves to false when no control row matches the grant', async () => {
    const { dbProvider } = makeDbProvider(() => ({ rows: [] }));
    const writer = new EmailIngestionLogWriterProvider(dbProvider);

    await expect(
      writer.recordIngest({
        tenantId: TENANT_ID,
        grantJti: 'unknown',
        outcome: IngestOutcome.QUARANTINED,
        reasonCode: 'NO_DOCUMENTS',
        documentCount: 0,
      }),
    ).resolves.toBe(false);
  });
});

describe('EmailIngestionLogProvider.list', () => {
  function makeDb(rows: Record<string, unknown>[], total: number) {
    const calls: Call[] = [];
    const query = vi.fn().mockImplementation((text: string, params: unknown[]) => {
      calls.push({ text, params });
      return text.includes('count(*)')
        ? { rows: [{ total }], rowCount: 1 }
        : { rows, rowCount: rows.length };
    });
    return { db: { query } as unknown as TenantAwareDBClient, calls };
  }

  it('returns nothing without querying when the scope is empty', async () => {
    const { db, calls } = makeDb([], 0);
    const result = await new EmailIngestionLogProvider(db).list({ ownerIds: [] });
    expect(result).toEqual({ items: [], totalCount: 0 });
    expect(calls).toHaveLength(0);
  });

  it('lists a page and counts the whole filtered log for the owners in scope', async () => {
    const row = { id: 'log-1', owner_id: TENANT_ID };
    const { db, calls } = makeDb([row], 7);
    const result = await new EmailIngestionLogProvider(db).list({
      ownerIds: [TENANT_ID],
      problemsOnly: true,
      limit: 5,
      offset: 10,
    });

    expect(result).toEqual({ items: [row], totalCount: 7 });
    const list = calls.find(call => call.text.includes('ORDER BY received_at DESC'))!;
    expect(list.params).toEqual(expect.arrayContaining([[TENANT_ID], true, 5, 10]));
  });

  it('clamps the page size to 200 and skips the list query for a limit of 0', async () => {
    const big = makeDb([], 0);
    await new EmailIngestionLogProvider(big.db).list({ ownerIds: [TENANT_ID], limit: 10_000 });
    const list = big.calls.find(call => call.text.includes('ORDER BY'))!;
    expect(list.params).toContain(200);

    const none = makeDb([], 3);
    const result = await new EmailIngestionLogProvider(none.db).list({
      ownerIds: [TENANT_ID],
      limit: 0,
    });
    expect(result.totalCount).toBe(3);
    expect(none.calls.some(call => call.text.includes('ORDER BY'))).toBe(false);
  });
});

describe('parseEmailTreatmentSummary', () => {
  it('caps lists and strings', () => {
    const parsed = parseEmailTreatmentSummary({
      internalLinks: Array.from({ length: 50 }, () => ({
        pattern: 'p'.repeat(1000),
        status: 'NOT_FOUND',
        documents: 0,
      })),
    });
    expect(parsed?.internalLinks).toHaveLength(20);
    expect(parsed?.internalLinks?.[0].pattern).toHaveLength(300);
  });

  it('returns null for missing or malformed input', () => {
    expect(parseEmailTreatmentSummary(null)).toBeNull();
    expect(parseEmailTreatmentSummary({ attachments: { kept: -1, dropped: 0 } })).toBeNull();
    expect(parseEmailTreatmentSummary({ unreadable: 'SOMETHING_ELSE' })).toBeNull();
  });

  it('keeps why an email was unreadable and the attachments skipped before treatment', () => {
    const parsed = parseEmailTreatmentSummary({
      unreadable: 'OVERSIZE_MESSAGE',
      attachments: { kept: 0, dropped: 0, skipped: 2, skippedTypes: ['xlsx', 'text/calendar'] },
    });
    expect(parsed?.unreadable).toBe('OVERSIZE_MESSAGE');
    expect(parsed?.attachments).toMatchObject({ skipped: 2, skippedTypes: ['xlsx', 'text/calendar'] });
  });

  it('accepts a summary from a gateway that does not report skipped attachments', () => {
    const parsed = parseEmailTreatmentSummary({ attachments: { kept: 1, dropped: 0 } });
    expect(parsed?.attachments).toMatchObject({ kept: 1, skippedTypes: null });
    expect(parsed?.unreadable).toBeUndefined();
  });
});
