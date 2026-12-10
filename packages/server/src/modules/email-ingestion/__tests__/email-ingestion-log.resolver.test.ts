import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { emailIngestionLogResolver } from '../resolvers/email-ingestion-log.resolver.js';
import { EmailIngestionLogProvider } from '../providers/email-ingestion-log.provider.js';
import type { IListEmailIngestionLogResult } from '../types.js';

const BUSINESS_ID = 'business-uuid-1';

function makeInjector(overrides: {
  getReadScope?: ReturnType<typeof vi.fn>;
  list?: ReturnType<typeof vi.fn>;
  loadCharge?: ReturnType<typeof vi.fn>;
  loadBusiness?: ReturnType<typeof vi.fn>;
}): Injector {
  const providers = new Map<unknown, unknown>([
    [ScopeProvider, { getReadScope: overrides.getReadScope ?? vi.fn().mockResolvedValue([BUSINESS_ID]) }],
    [
      EmailIngestionLogProvider,
      { list: overrides.list ?? vi.fn().mockResolvedValue({ items: [], totalCount: 0 }) },
    ],
    [ChargesProvider, { getChargeByIdLoader: { load: overrides.loadCharge ?? vi.fn() } }],
    [BusinessesProvider, { getBusinessByIdLoader: { load: overrides.loadBusiness ?? vi.fn() } }],
  ]);
  return {
    get: <T>(token: unknown): T => {
      if (!providers.has(token)) throw new Error(`Unexpected provider: ${String(token)}`);
      return providers.get(token) as T;
    },
  } as unknown as Injector;
}

const ROW: IListEmailIngestionLogResult = {
  id: 'log-1',
  owner_id: BUSINESS_ID,
  correlation_id: 'corr-1',
  message_id: '<m1@example.com>',
  received_at: new Date('2026-12-01T10:00:00.000Z'),
  from_address: 'supplier@example.com',
  from_name: 'Supplier Ltd',
  subject: 'Invoice 1001',
  classification: 'FORWARDED',
  business_id: 'supplier-business',
  outcome: 'quarantined',
  reason_code: 'NO_DOCUMENTS',
  document_count: 0,
  charge_id: null,
  treatment: {
    body: 'NOT_REQUESTED',
    internalLinks: [{ pattern: 'https://vendor.example/doc', status: 'NOT_FOUND', documents: 0 }],
  },
};

describe('Query.emailIngestionLog', () => {
  const resolver = emailIngestionLogResolver.Query.emailIngestionLog!;

  it('checks the business is in scope and lists its log with the filter and paging', async () => {
    const getReadScope = vi.fn().mockResolvedValue([BUSINESS_ID]);
    const list = vi.fn().mockResolvedValue({ items: [ROW], totalCount: 1 });
    const injector = makeInjector({ getReadScope, list });

    const result = await resolver(
      {} as never,
      { businessId: BUSINESS_ID, filter: { problemsOnly: true }, limit: 25, offset: 50 },
      { injector } as never,
      {} as never,
    );

    expect(getReadScope).toHaveBeenCalledWith([BUSINESS_ID]);
    expect(list).toHaveBeenCalledWith({
      ownerIds: [BUSINESS_ID],
      problemsOnly: true,
      limit: 25,
      offset: 50,
    });
    expect(result).toEqual({ items: [ROW], totalCount: 1 });
  });

  it('refuses a business outside the caller scope', async () => {
    const list = vi.fn();
    const injector = makeInjector({
      getReadScope: vi.fn().mockRejectedValue(new Error('Business not in scope')),
      list,
    });

    await expect(
      resolver(
        {} as never,
        { businessId: 'someone-else', limit: 50, offset: 0 },
        { injector } as never,
        {} as never,
      ),
    ).rejects.toThrow('Business not in scope');
    expect(list).not.toHaveBeenCalled();
  });
});

describe('EmailIngestionLogEntry', () => {
  const entry = emailIngestionLogResolver.EmailIngestionLogEntry;
  // Field resolvers are plain functions here; call them as the executor would.
  const call = (field: keyof typeof entry, row: IListEmailIngestionLogResult, injector?: Injector) =>
    (entry[field] as (...args: unknown[]) => unknown)(row, {}, { injector }, {});

  it('maps the stored outcome and classification to the schema enums', () => {
    expect(call('outcome', ROW)).toBe('QUARANTINED');
    expect(call('outcome', { ...ROW, outcome: null })).toBeNull();
    expect(call('classification', ROW)).toBe('FORWARDED');
    expect(call('classification', { ...ROW, classification: 'bogus' })).toBeNull();
  });

  it('serves the treatment summary, and null for a malformed one', () => {
    expect(call('treatment', ROW)).toMatchObject({
      body: 'NOT_REQUESTED',
      internalLinks: [{ status: 'NOT_FOUND', pattern: 'https://vendor.example/doc' }],
    });
    expect(call('treatment', { ...ROW, treatment: { body: 42 } })).toBeNull();
  });

  it('links the charge, and gives null when there is none or it is gone', async () => {
    const charge = { id: 'charge-1' };
    const loadCharge = vi.fn().mockResolvedValueOnce(charge).mockResolvedValueOnce(undefined);
    const injector = makeInjector({ loadCharge });

    await expect(call('charge', { ...ROW, charge_id: 'charge-1' }, injector)).resolves.toBe(charge);
    await expect(call('charge', { ...ROW, charge_id: 'charge-2' }, injector)).resolves.toBeNull();
    expect(call('charge', ROW, injector)).toBeNull();
    expect(loadCharge).toHaveBeenCalledTimes(2);
  });

  it('resolves the recognized business', async () => {
    const business = { id: 'supplier-business' };
    const loadBusiness = vi.fn().mockResolvedValue(business);
    const injector = makeInjector({ loadBusiness });

    await expect(call('business', ROW, injector)).resolves.toBe(business);
    expect(call('business', { ...ROW, business_id: null }, injector)).toBeNull();
  });
});
