import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { emailIngestionIngestResolver } from '../resolvers/email-ingestion-ingest.resolver.js';
import { EmailIngestionIngestProvider } from '../providers/email-ingestion-ingest.provider.js';
import { EmailIngestionLogWriterProvider } from '../providers/email-ingestion-log-writer.provider.js';

/** The email log writer is best effort and never throws; its own tests are in email-ingestion-log.provider.test.ts. */
const logWriter = {
  recordControl: vi.fn().mockResolvedValue(true),
  recordIngest: vi.fn().mockResolvedValue(true),
};
import { IngestOutcome, IngestReasonCode } from '../contracts.js';

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

const BASE_INPUT = {
  grantJti: 'jti-uuid',
  idempotencyKey: 'idem-key-001',
  tenantId: 'tenant-uuid-a',
  messageId: 'msg-abc-123',
  rawMessageHash: 'sha256-abc',
  correlationId: 'corr-001',
  extractedDocuments: [{ hash: 'doc-hash', sizeBytes: 1024, mimeType: 'application/pdf', filename: 'invoice.pdf' }],
};

function makeInjector(ingestResult: Awaited<ReturnType<EmailIngestionIngestProvider['performIngest']>>): Injector {
  const ingestProvider: Partial<EmailIngestionIngestProvider> = {
    performIngest: vi.fn().mockResolvedValue(ingestResult),
  };

  return {
    get: <T>(token: unknown): T => {
      if (token === EmailIngestionIngestProvider) return ingestProvider as unknown as T;
      if (token === EmailIngestionLogWriterProvider) return logWriter as unknown as T;
      throw new Error(`Unexpected provider: ${String(token)}`);
    },
  } as unknown as Injector;
}

// ---------------------------------------------------------------------------
// Mutation.ingestEmail resolver
// ---------------------------------------------------------------------------

describe('Mutation.ingestEmail', () => {
  const resolver = emailIngestionIngestResolver.Mutation!.ingestEmail!;

  it('returns IngestEmailSuccess with INSERTED outcome on happy path', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.INSERTED,
      ingestId: 'ingest-uuid-1',
      auditId: 'audit-uuid-1',
    });

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'INSERTED',
      ingestId: 'ingest-uuid-1',
      auditId: 'audit-uuid-1',
    });
  });

  it('returns IngestEmailSuccess with DUPLICATE outcome when idempotency key was seen', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.DUPLICATE,
      existingIngestId: 'ingest-uuid-prior',
      auditId: 'audit-uuid-prior',
    });

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'DUPLICATE',
      existingIngestId: 'ingest-uuid-prior',
    });
  });

  it('returns IngestEmailSuccess with DUPLICATE outcome when dedup fingerprint was seen', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.DUPLICATE,
      existingIngestId: 'ingest-uuid-dedup',
      auditId: 'audit-uuid-dedup',
    });

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'DUPLICATE',
      existingIngestId: 'ingest-uuid-dedup',
    });
  });

  it('returns IngestEmailSuccess with QUARANTINED outcome when no documents extracted', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.QUARANTINED,
      auditId: 'audit-uuid-q',
      reasonCode: IngestReasonCode.NO_DOCUMENTS,
    });

    const result = await resolver(
      {} as never,
      { input: { ...BASE_INPUT, extractedDocuments: [] } },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'QUARANTINED',
      reasonCode: IngestReasonCode.NO_DOCUMENTS,
    });
  });

  it('returns IngestEmailSuccess with REJECTED outcome when grant is invalid', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.REJECTED,
      reasonCode: IngestReasonCode.GRANT_INVALID,
    });

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'REJECTED',
      reasonCode: IngestReasonCode.GRANT_INVALID,
    });
  });

  it('returns IngestEmailSuccess with REJECTED outcome on tenant mismatch', async () => {
    const injector = makeInjector({
      outcome: IngestOutcome.REJECTED,
      reasonCode: IngestReasonCode.TENANT_MISMATCH,
    });

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'IngestEmailSuccess',
      outcome: 'REJECTED',
      reasonCode: IngestReasonCode.TENANT_MISMATCH,
    });
  });

  it('returns CommonError on unexpected provider failure', async () => {
    const ingestProvider: Partial<EmailIngestionIngestProvider> = {
      performIngest: vi.fn().mockRejectedValue(new Error('DB connection lost')),
    };
    const injector: Injector = {
      get: <T>(token: unknown): T => {
        if (token === EmailIngestionIngestProvider) return ingestProvider as unknown as T;
      if (token === EmailIngestionLogWriterProvider) return logWriter as unknown as T;
        throw new Error(`Unexpected provider: ${String(token)}`);
      },
    } as unknown as Injector;

    const result = await resolver(
      {} as never,
      { input: BASE_INPUT },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: expect.stringContaining('ingest'),
    });
  });

  it('passes all input fields to performIngest', async () => {
    const performIngest = vi.fn().mockResolvedValue({
      outcome: IngestOutcome.INSERTED,
      ingestId: 'x',
      auditId: 'y',
    });
    const injector: Injector = {
      get: <T>(token: unknown): T => {
        if (token === EmailIngestionIngestProvider) return { performIngest } as unknown as T;
        if (token === EmailIngestionLogWriterProvider) return logWriter as unknown as T;
        throw new Error(`Unexpected provider: ${String(token)}`);
      },
    } as unknown as Injector;

    await resolver({} as never, { input: BASE_INPUT }, { injector } as never, {} as never);

    expect(performIngest).toHaveBeenCalledWith(
      expect.objectContaining({
        grantJti: 'jti-uuid',
        idempotencyKey: 'idem-key-001',
        tenantId: 'tenant-uuid-a',
        messageId: 'msg-abc-123',
        rawMessageHash: 'sha256-abc',
        correlationId: 'corr-001',
      }),
      // the resolver forwards its operation injector so the provider can run OCR
      injector,
    );
  });

  it('completes the email log row with the outcome, document count, charge and treatment', async () => {
    logWriter.recordIngest.mockClear();
    const injector = makeInjector({
      outcome: IngestOutcome.INSERTED,
      ingestId: 'charge-uuid-1',
      auditId: 'audit-uuid-1',
    });
    const treatment = { body: 'RENDERED' as const };

    await resolver(
      {} as never,
      { input: { ...BASE_INPUT, treatment } },
      { injector } as never,
      {} as never,
    );

    expect(logWriter.recordIngest).toHaveBeenCalledWith({
      tenantId: 'tenant-uuid-a',
      grantJti: 'jti-uuid',
      outcome: IngestOutcome.INSERTED,
      reasonCode: null,
      documentCount: 1,
      chargeCandidateId: 'charge-uuid-1',
      treatment,
    });
  });

  it('links a duplicate to the charge of its first delivery and records the reason code', async () => {
    logWriter.recordIngest.mockClear();
    const duplicate = makeInjector({
      outcome: IngestOutcome.DUPLICATE,
      existingIngestId: 'charge-uuid-0',
      auditId: 'audit',
    });
    await resolver({} as never, { input: BASE_INPUT }, { injector: duplicate } as never, {} as never);
    expect(logWriter.recordIngest).toHaveBeenLastCalledWith(
      expect.objectContaining({ outcome: IngestOutcome.DUPLICATE, chargeCandidateId: 'charge-uuid-0' }),
    );

    const quarantined = makeInjector({
      outcome: IngestOutcome.QUARANTINED,
      auditId: 'audit',
      reasonCode: IngestReasonCode.NO_DOCUMENTS,
    });
    await resolver(
      {} as never,
      { input: { ...BASE_INPUT, extractedDocuments: [] } },
      { injector: quarantined } as never,
      {} as never,
    );
    expect(logWriter.recordIngest).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: IngestOutcome.QUARANTINED,
        reasonCode: IngestReasonCode.NO_DOCUMENTS,
        documentCount: 0,
        chargeCandidateId: null,
      }),
    );
  });

  it('records a null outcome when ingest throws', async () => {
    logWriter.recordIngest.mockClear();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ingestProvider = { performIngest: vi.fn().mockRejectedValue(new Error('boom')) };
    const injector = {
      get: <T>(token: unknown): T => {
        if (token === EmailIngestionIngestProvider) return ingestProvider as unknown as T;
        if (token === EmailIngestionLogWriterProvider) return logWriter as unknown as T;
        throw new Error(`Unexpected provider: ${String(token)}`);
      },
    } as unknown as Injector;

    await resolver({} as never, { input: BASE_INPUT }, { injector } as never, {} as never);

    expect(logWriter.recordIngest).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: null, grantJti: 'jti-uuid' }),
    );
    errorSpy.mockRestore();
  });
});
