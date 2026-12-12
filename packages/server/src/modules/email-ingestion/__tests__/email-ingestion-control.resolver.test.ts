import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { GraphQLError } from 'graphql';
import { emailIngestionControlResolver } from '../resolvers/email-ingestion-control.resolver.js';
import { EmailIngestionControlProvider } from '../providers/email-ingestion-control.provider.js';
import { EmailIngestionLogWriterProvider } from '../providers/email-ingestion-log-writer.provider.js';

/** The email log writer is best effort and never throws; its own tests are in email-ingestion-log.provider.test.ts. */
const logWriter = {
  recordControl: vi.fn().mockResolvedValue(true),
  recordIngest: vi.fn().mockResolvedValue(true),
};
import { EmailKind } from '../helpers/email-ingestion-classify.helper.js';

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

const GRANT_TTL_MS = 5 * 60 * 1000; // 5 minutes

const baseInput = {
  recipientAlias: 'invoice@tenant.example.com',
  messageId: 'msg-abc-123',
  rawMessageHash: 'sha256-abc',
  receivedAt: new Date().toISOString(),
  correlationId: 'corr-xyz-001',
};

const mockGrant = {
  jti: 'jti-uuid',
  tenantId: 'tenant-uuid-1',
  messageId: 'msg-abc-123',
  rawMessageHash: 'sha256-abc',
  action: 'ingest',
  expiresAt: new Date(Date.now() + GRANT_TTL_MS),
  decisionId: 'decision-uuid',
  auditId: 'audit-uuid',
};

// The tenant under test: its own group and one colleague's domain, so the
// classifier can tell the tenant's own addresses from an issuer's.
const mailContext = {
  ownAddresses: new Set(['invoice@tenant.example.com', 'group@tenant.example']),
  ownDomains: new Set(['tenant.example']),
  ownNames: ['Tenant Ltd'],
  invoicePlatformSenders: new Set(['notify@morning.co']),
};

function makeInjector(overrides: Partial<EmailIngestionControlProvider> = {}): Injector {
  const controlProvider: Partial<EmailIngestionControlProvider> = {
    resolveAlias: vi.fn().mockResolvedValue({ found: true, tenantId: 'tenant-uuid-1' }),
    loadTenantMailContext: vi.fn().mockResolvedValue(mailContext),
    recognizeBusinessFromClassification: vi
      .fn()
      .mockResolvedValue({ businessId: null, config: {} }),
    getSenderTagIds: vi.fn().mockResolvedValue([]),
    issueGrant: vi.fn().mockResolvedValue(mockGrant),
    ...overrides,
  };

  return {
    get: <T>(token: unknown): T => {
      if (token === EmailIngestionControlProvider) return controlProvider as unknown as T;
      if (token === EmailIngestionLogWriterProvider) return logWriter as unknown as T;
      throw new Error(`Unexpected provider: ${String(token)}`);
    },
  } as unknown as Injector;
}

// ---------------------------------------------------------------------------
// Mutation.requestIngestControl resolver
// ---------------------------------------------------------------------------

describe('Mutation.requestIngestControl', () => {
  const resolver = emailIngestionControlResolver.Mutation!.requestIngestControl!;

  it('resolves alias and returns IngestControlDecision on success', async () => {
    const injector = makeInjector();
    const result = await resolver(
      {} as never,
      { input: baseInput },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      tenantId: 'tenant-uuid-1',
      decisionId: 'decision-uuid',
      auditId: 'audit-uuid',
      grant: expect.objectContaining({
        jti: 'jti-uuid',
        tenantId: 'tenant-uuid-1',
        action: 'ingest',
      }),
    });
  });

  it('calls resolveAlias with the recipientAlias from input', async () => {
    const resolveAlias = vi.fn().mockResolvedValue({ found: true, tenantId: 'tenant-uuid-1' });
    const injector = makeInjector({ resolveAlias, issueGrant: vi.fn().mockResolvedValue(mockGrant) });

    await resolver(
      {} as never,
      { input: { ...baseInput, recipientAlias: 'test@example.com' } },
      { injector } as never,
      {} as never,
    );

    expect(resolveAlias).toHaveBeenCalledWith('test@example.com');
  });

  it('returns CommonError when alias is unknown', async () => {
    const injector = makeInjector({
      resolveAlias: vi.fn().mockResolvedValue({ found: false, reason: 'UNKNOWN_ALIAS' }),
    });

    const result = await resolver(
      {} as never,
      { input: baseInput },
      { injector } as never,
      {} as never,
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: expect.stringContaining('UNKNOWN_ALIAS'),
    });
  });

  it('does not call issueGrant when alias resolution fails', async () => {
    const issueGrant = vi.fn();
    const injector = makeInjector({
      resolveAlias: vi.fn().mockResolvedValue({ found: false, reason: 'UNKNOWN_ALIAS' }),
      issueGrant,
    });

    await resolver(
      {} as never,
      { input: baseInput },
      { injector } as never,
      {} as never,
    );

    expect(issueGrant).not.toHaveBeenCalled();
  });

  it('throws GraphQLError on unexpected provider failure', async () => {
    const injector = makeInjector({
      resolveAlias: vi.fn().mockRejectedValue(new Error('DB down')),
    });

    await expect(
      resolver({} as never, { input: baseInput }, { injector } as never, {} as never),
    ).rejects.toThrow(GraphQLError);
  });

  // #4344/#4348: a dead pooled connection used to reach the gateway as HTTP 200 with
  // an errors[] array, which its `isRetryable` declines — so control failed after a
  // single attempt and the widened CONTROL_MAX_RETRIES from #4347 never engaged for
  // the very failure it was widened for. Marking it 503 re-arms that budget.
  it('marks a connection-level failure 503 so the gateway retries it', async () => {
    const injector = makeInjector({
      resolveAlias: vi.fn().mockRejectedValue(new Error('Connection terminated unexpectedly')),
    });

    // The resolver type allows a plain value, so wrap it to reach `.then`.
    const err = await Promise.resolve(
      resolver({} as never, { input: baseInput }, { injector } as never, {} as never),
    ).then(
      () => null,
      (e: GraphQLError) => e,
    );

    expect(err).toBeInstanceOf(GraphQLError);
    expect(err?.extensions.http).toEqual({ status: 503 });
    expect(err?.extensions.code).toBe('SERVICE_UNAVAILABLE');
  });

  // The other half of the contract: a rejected statement is a real answer and will
  // fail identically on every retry, so it must NOT spend the gateway's budget.
  it('leaves a statement error unmarked, so the gateway does not retry it', async () => {
    const statementError: NodeJS.ErrnoException = new Error(
      'permission denied for table alias_routing',
    );
    statementError.code = '42501';
    const injector = makeInjector({
      resolveAlias: vi.fn().mockRejectedValue(statementError),
    });

    // The resolver type allows a plain value, so wrap it to reach `.then`.
    const err = await Promise.resolve(
      resolver({} as never, { input: baseInput }, { injector } as never, {} as never),
    ).then(
      () => null,
      (e: GraphQLError) => e,
    );

    expect(err).toBeInstanceOf(GraphQLError);
    expect(err?.extensions.http).toBeUndefined();
    expect(err?.extensions.code).toBe('INTERNAL_SERVER_ERROR');
  });

  it('passes correlationId and messageId to issueGrant', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const injector = makeInjector({ issueGrant });

    await resolver(
      {} as never,
      { input: { ...baseInput, correlationId: 'corr-999' } },
      { injector } as never,
      {} as never,
    );

    const callArg = issueGrant.mock.calls[0][0];
    expect(callArg.correlationId).toBe('corr-999');
    expect(callArg.messageId).toBe(baseInput.messageId);
  });

  it('recognizes the issuer from senderEvidence and returns the business config', async () => {
    const recognizeBusinessFromClassification = vi.fn().mockResolvedValue({
      businessId: 'biz-1',
      config: {
        emailBody: true,
        attachments: ['PDF'],
        internalEmailLinks: ['https://acme.com/inv'],
      },
    });
    const injector = makeInjector({ recognizeBusinessFromClassification });

    const result = await resolver(
      {} as never,
      { input: { ...baseInput, senderEvidence: { from: 'vendor@acme.com' } } },
      { injector } as never,
      {} as never,
    );

    expect(recognizeBusinessFromClassification).toHaveBeenCalledWith(
      'tenant-uuid-1',
      expect.objectContaining({ issuerCandidates: ['vendor@acme.com'] }),
    );
    expect(result).toMatchObject({
      businessEmailConfig: {
        businessId: 'biz-1',
        emailBody: true,
        attachments: ['PDF'],
        internalEmailLinks: ['https://acme.com/inv'],
      },
    });
  });

  it('returns null businessEmailConfig when no business is recognized', async () => {
    const injector = makeInjector();
    const result = await resolver(
      {} as never,
      { input: baseInput },
      { injector } as never,
      {} as never,
    );

    expect((result as { businessEmailConfig: unknown }).businessEmailConfig).toBeNull();
  });

  it('binds the recognized businessId into the issued grant', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const recognizeBusinessFromClassification = vi
      .fn()
      .mockResolvedValue({ businessId: 'biz-7', config: {} });
    const injector = makeInjector({ issueGrant, recognizeBusinessFromClassification });

    await resolver(
      {} as never,
      { input: { ...baseInput, senderEvidence: { from: 'vendor@acme.com' } } },
      { injector } as never,
      {} as never,
    );

    expect(issueGrant.mock.calls[0][0].businessId).toBe('biz-7');
  });

  it('marks a self-issued email SELF_ISSUED, binds no business and skips recognition', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const recognizeBusinessFromClassification = vi.fn();
    const injector = makeInjector({ issueGrant, recognizeBusinessFromClassification });

    const result = await resolver(
      {} as never,
      {
        input: {
          ...baseInput,
          // Relayed by the tenant's invoicing platform with no external address
          // anywhere — a copy of a document the tenant issued itself.
          senderEvidence: {
            from: 'group@tenant.example',
            replyTo: 'notify@morning.co',
            originalSender: 'notify@morning.co',
            listAddresses: ['group@tenant.example'],
          },
        },
      },
      { injector } as never,
      {} as never,
    );

    expect(issueGrant.mock.calls[0][0]).toMatchObject({
      businessId: null,
      classification: EmailKind.SELF_ISSUED,
    });
    // Recognition is skipped entirely — there is nothing to attribute.
    expect(recognizeBusinessFromClassification).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      businessEmailConfig: null,
      classification: EmailKind.SELF_ISSUED,
    });
  });

  it('attributes a supplier invoice relayed through the tenant own group to the supplier', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    // The live From is the tenant's own forwarding group, which the old
    // single-address heuristic flagged as self-issued and dropped. The group address
    // is now excluded from candidacy, so the supplier behind it is what gets matched.
    const recognizeBusinessFromClassification = vi
      .fn()
      .mockResolvedValue({ businessId: 'biz-vendor', config: { attachments: ['PDF'] } });
    const injector = makeInjector({ issueGrant, recognizeBusinessFromClassification });

    const result = await resolver(
      {} as never,
      {
        input: {
          ...baseInput,
          senderEvidence: {
            from: 'group@tenant.example',
            listAddresses: ['group@tenant.example'],
            issuerCandidates: ['group@tenant.example', 'billing@vendor.example'],
          },
        },
      },
      { injector } as never,
      {} as never,
    );

    expect(recognizeBusinessFromClassification).toHaveBeenCalledWith(
      'tenant-uuid-1',
      expect.objectContaining({ issuerCandidates: ['billing@vendor.example'] }),
    );
    // The recognized external business is bound — not the tenant.
    expect(issueGrant.mock.calls[0][0].businessId).toBe('biz-vendor');
    // and its treatment config is returned so the gateway does the document work.
    expect(result).toMatchObject({
      businessEmailConfig: { businessId: 'biz-vendor', attachments: ['PDF'] },
    });
  });
  it('binds the tags of the sender tag rules matching the live From into the grant', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const getSenderTagIds = vi.fn().mockResolvedValue(['tag-person-a']);
    const injector = makeInjector({ issueGrant, getSenderTagIds });

    await resolver(
      {} as never,
      {
        input: {
          ...baseInput,
          senderEvidence: { from: 'Person A <person_a@gmail.com>' },
        },
      },
      { injector } as never,
      {} as never,
    );

    expect(getSenderTagIds).toHaveBeenCalledWith('tenant-uuid-1', 'Person A <person_a@gmail.com>');
    expect(issueGrant.mock.calls[0][0].tagIds).toEqual(['tag-person-a']);
  });

  it('binds no tags when no sender tag rule matches', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const injector = makeInjector({ issueGrant });

    await resolver(
      {} as never,
      { input: { ...baseInput, senderEvidence: { from: 'vendor@acme.com' } } },
      { injector } as never,
      {} as never,
    );

    expect(issueGrant.mock.calls[0][0].tagIds).toEqual([]);
  });

  it('does not look up sender tags for a self-issued email', async () => {
    const issueGrant = vi.fn().mockResolvedValue(mockGrant);
    const getSenderTagIds = vi.fn().mockResolvedValue(['tag-x']);
    const injector = makeInjector({ issueGrant, getSenderTagIds });

    await resolver(
      {} as never,
      {
        input: {
          ...baseInput,
          senderEvidence: {
            from: 'group@tenant.example',
            replyTo: 'notify@morning.co',
            originalSender: 'notify@morning.co',
            listAddresses: ['group@tenant.example'],
          },
        },
      },
      { injector } as never,
      {} as never,
    );

    expect(getSenderTagIds).not.toHaveBeenCalled();
    expect(issueGrant.mock.calls[0][0]).toMatchObject({
      classification: EmailKind.SELF_ISSUED,
      tagIds: [],
    });
  });

  it('writes the email log row with the subject, sender, classification and grant', async () => {
    logWriter.recordControl.mockClear();
    const injector = makeInjector();

    await resolver(
      {} as never,
      {
        input: {
          ...baseInput,
          subject: 'Invoice 1001',
          senderEvidence: { from: 'supplier@vendor.example', fromDisplayName: 'Vendor Ltd' },
        },
      },
      { injector } as never,
      {} as never,
    );

    expect(logWriter.recordControl).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-uuid-1',
        correlationId: 'corr-xyz-001',
        grantJti: 'jti-uuid',
        messageId: 'msg-abc-123',
        fromAddress: 'supplier@vendor.example',
        fromName: 'Vendor Ltd',
        subject: 'Invoice 1001',
        businessId: null,
      }),
    );
  });

  it('writes no log row for an unknown alias', async () => {
    logWriter.recordControl.mockClear();
    const injector = makeInjector({
      resolveAlias: vi.fn().mockResolvedValue({ found: false, reason: 'UNKNOWN_ALIAS' }),
    });

    await resolver({} as never, { input: baseInput }, { injector } as never, {} as never);

    expect(logWriter.recordControl).not.toHaveBeenCalled();
  });
});
