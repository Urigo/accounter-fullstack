import { describe, expect, it, vi } from 'vitest';
import { LedgerRecordsLockProvider } from '../../ledger/providers/ledger-records-lock.provider.js';
import { LedgerYearEndBalancesProvider } from '../../ledger/providers/ledger-year-end-balances.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { GraphQLError } from 'graphql';
import { AdminContextProvider } from '../providers/admin-context.provider.js';
import { adminContextRow } from './admin-context-row.js';
import type { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';

// One query loads a context: the admin context row, with its security businesses as a column.
const QUERIES_PER_CONTEXT_LOAD = 1;

function createProvider(options: {
  businessId: string | null;
  activeReadScopeBusinessIds?: string[];
  row?: Record<string, unknown>;
  rowsByOwnerId?: Record<string, Record<string, unknown>>;
}) {
  const query = vi.fn().mockImplementation((_statement, values) => {
    if (options.rowsByOwnerId) {
      const serializedValues = JSON.stringify(values ?? []);
      for (const [ownerId, row] of Object.entries(options.rowsByOwnerId)) {
        if (serializedValues.includes(ownerId)) {
          return Promise.resolve({ rows: [row], rowCount: 1 });
        }
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    }

    return Promise.resolve({
      rows: options.row ? [options.row] : [],
      rowCount: options.row ? 1 : 0,
    });
  });

  const db = {
    query,
  } as unknown as TenantAwareDBClient;

  const auth = {
    getAuthContext: vi.fn().mockResolvedValue(
      options.businessId
        ? {
            authType: 'session',
            tenant: { businessId: options.businessId },
            ...(options.activeReadScopeBusinessIds
              ? {
                  activeReadScope: {
                    businessIds: options.activeReadScopeBusinessIds,
                  },
                }
              : {}),
          }
        : null,
    ),
  } as unknown as AuthContextProvider;

  return {
    provider: new AdminContextProvider(auth, db, new AuditLogsProvider(db), new LedgerRecordsLockProvider(db),
    new LedgerYearEndBalancesProvider(db)),
    query,
    auth,
  };
}

describe('AdminContext DI Integration', () => {
  it('loads admin context through provider injection', async () => {
    const { provider, query, auth } = createProvider({
      businessId: 'owner-a',
      row: adminContextRow({
        id: 'owner-a',
        default_local_currency: 'USD',
        default_fiat_currency_for_crypto_conversions: 'USD',
        initial_accounter_year: null,
      }),
    });

    const context = await provider.getVerifiedAdminContext();

    expect(context.ownerId).toBe('owner-a');
    expect(context.defaultLocalCurrency).toBe('USD');
    expect(auth.getAuthContext).toHaveBeenCalledTimes(1);
    // Two queries per load: the admin context row, then the tenant's security businesses,
    // which join internalWalletsIds.
    expect(query).toHaveBeenCalledTimes(QUERIES_PER_CONTEXT_LOAD);
  });

  it('uses single-business active scope as owner selection', async () => {
    const primaryOwnerId = 'owner-primary';
    const scopedOwnerId = 'owner-scoped';
    const { provider } = createProvider({
      businessId: primaryOwnerId,
      activeReadScopeBusinessIds: [scopedOwnerId],
      rowsByOwnerId: {
        [scopedOwnerId]: adminContextRow({
          id: scopedOwnerId,
          default_local_currency: 'USD',
          default_fiat_currency_for_crypto_conversions: 'USD',
          initial_accounter_year: null,
        }),
      },
    });

    const context = await provider.getVerifiedAdminContext();
    expect(context.ownerId).toBe(scopedOwnerId);
  });

  it('prefers primary tenant business when it is inside multi-business scope', async () => {
    const primaryOwnerId = 'owner-primary';
    const { provider } = createProvider({
      businessId: primaryOwnerId,
      activeReadScopeBusinessIds: ['owner-scoped-a', primaryOwnerId, 'owner-scoped-b'],
      rowsByOwnerId: {
        [primaryOwnerId]: adminContextRow({
          id: primaryOwnerId,
          default_local_currency: 'USD',
          default_fiat_currency_for_crypto_conversions: 'USD',
          initial_accounter_year: null,
        }),
      },
    });

    const context = await provider.getVerifiedAdminContext();
    expect(context.ownerId).toBe(primaryOwnerId);
  });

  it('falls back to first scoped business when primary tenant business is outside scope', async () => {
    const primaryOwnerId = 'owner-primary';
    const firstScopedOwnerId = 'owner-scoped-a';
    const { provider } = createProvider({
      businessId: primaryOwnerId,
      activeReadScopeBusinessIds: [firstScopedOwnerId, 'owner-scoped-b'],
      rowsByOwnerId: {
        [firstScopedOwnerId]: adminContextRow({
          id: firstScopedOwnerId,
          default_local_currency: 'USD',
          default_fiat_currency_for_crypto_conversions: 'USD',
          initial_accounter_year: null,
        }),
      },
    });

    const context = await provider.getVerifiedAdminContext();
    expect(context.ownerId).toBe(firstScopedOwnerId);
  });

  it('isolates admin context between concurrent requests', async () => {
    const requestA = createProvider({
      businessId: 'owner-a',
      row: adminContextRow({
        id: 'owner-a',
        default_local_currency: 'USD',
        default_fiat_currency_for_crypto_conversions: 'USD',
        initial_accounter_year: null,
      }),
    });

    const requestB = createProvider({
      businessId: 'owner-b',
      row: adminContextRow({
        id: 'owner-b',
        default_local_currency: 'EUR',
        default_fiat_currency_for_crypto_conversions: 'EUR',
        initial_accounter_year: null,
      }),
    });

    const [contextA, contextB] = await Promise.all([
      requestA.provider.getVerifiedAdminContext(),
      requestB.provider.getVerifiedAdminContext(),
    ]);

    expect(contextA.ownerId).toBe('owner-a');
    expect(contextB.ownerId).toBe('owner-b');
    expect(requestA.query).toHaveBeenCalledTimes(QUERIES_PER_CONTEXT_LOAD);
    expect(requestB.query).toHaveBeenCalledTimes(QUERIES_PER_CONTEXT_LOAD);
  });

  it('caches admin context within a single request', async () => {
    const { provider, query } = createProvider({
      businessId: 'owner-a',
      row: adminContextRow({
        id: 'owner-a',
        default_local_currency: 'USD',
        default_fiat_currency_for_crypto_conversions: 'USD',
        initial_accounter_year: null,
      }),
    });

    const [first, second] = await Promise.all([
      provider.getVerifiedAdminContext(),
      provider.getVerifiedAdminContext(),
    ]);

    expect(first.ownerId).toBe('owner-a');
    expect(second.ownerId).toBe('owner-a');
    expect(query).toHaveBeenCalledTimes(QUERIES_PER_CONTEXT_LOAD);
  });

  it('fails closed when auth context is unavailable (RLS guard path)', async () => {
    const { provider, query } = createProvider({
      businessId: null,
    });

    await expect(provider.getAdminContext()).rejects.toBeInstanceOf(GraphQLError);
    await expect(provider.getAdminContext()).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
    expect(query).not.toHaveBeenCalled();
  });
});
