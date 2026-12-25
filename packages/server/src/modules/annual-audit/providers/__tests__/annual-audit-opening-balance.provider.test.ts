import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { DynamicReportProvider } from '../../../reports/providers/dynamic-report.provider.js';
import { AnnualAuditProvider } from '../annual-audit.provider.js';

const OWNER = '00000000-0000-0000-0000-0000000000aa';

function statusOf(
  year: number,
  adminContext: { initialAccounterYear: number | null; dateEstablished: string | null },
) {
  const provider = new AnnualAuditProvider(
    { getVerifiedAdminContext: async () => adminContext } as unknown as AdminContextProvider,
    {} as DynamicReportProvider,
    { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) } as unknown as TenantAwareDBClient,
  );
  return provider.getOpeningBalanceStatus(OWNER, year);
}

describe('AnnualAuditProvider.getOpeningBalanceStatus', () => {
  // `userType` is an enum of the schema: a value it does not have fails the whole query
  it.each([
    { initialAccounterYear: null, dateEstablished: '2020-01-01' },
    { initialAccounterYear: 2020, dateEstablished: null },
  ])('says what is missing from the settings of a business: %o', async adminContext => {
    expect(await statusOf(2024, adminContext)).toMatchObject({
      userType: 'ERROR',
      derivedStatus: 'BLOCKED',
      errorMessage: expect.stringContaining('Business configuration is incomplete'),
    });
  });

  it('tells how the business relates to the audited year', async () => {
    const adminContext = { initialAccounterYear: 2022, dateEstablished: '2022-03-01' };
    expect(await statusOf(2021, adminContext)).toMatchObject({ userType: 'ERROR' });
    expect(await statusOf(2022, adminContext)).toMatchObject({ userType: 'NEW' });
    expect(await statusOf(2023, adminContext)).toMatchObject({ userType: 'CONTINUING' });
    expect(
      await statusOf(2022, { initialAccounterYear: 2022, dateEstablished: '2015-03-01' }),
    ).toMatchObject({ userType: 'MIGRATING' });
  });
});
