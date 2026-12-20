import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { Report1214ProfileProvider } from '../../../report-1214/providers/report-1214-profile.provider.js';
import { Shaam6111SettingsProvider } from '../../providers/shaam6111-settings.provider.js';
import { loadAnnualTaxData } from '../annual-tax-data.helper.js';
import { SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE } from '../shaam6111-computation.helper.js';
import { getShaam6111Data } from '../shaam6111.helper.js';

vi.mock('../annual-tax-data.helper.js', () => ({ loadAnnualTaxData: vi.fn() }));
vi.mock('../company-identity.helper.js', () => ({ loadCompanyIdentity: vi.fn() }));
vi.mock('../depreciation-report.helper.js', () => ({
  calculateDepreciationAmount: vi.fn().mockResolvedValue({ totalDepreciationYearlyAmount: 0 }),
}));

const SESSION_OWNER = 'session-owner';
const REPORTED_BUSINESS = 'reported-business';

function injectorWith(reportedAdminContext: unknown): Injector {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({ ownerId: SESSION_OWNER }),
        adminContextByOwnerIdLoader: { load: async () => reportedAdminContext },
      },
    ],
    [
      BusinessesProvider,
      { getBusinessByIdLoader: { load: async () => ({ id: REPORTED_BUSINESS, vat_number: '1' }) } },
    ],
    [AdminBusinessesProvider, { getAdminBusinessByIdLoader: { load: async () => null } }],
    [Report1214ProfileProvider, { getProfileByOwnerAndYearLoader: { load: async () => null } }],
    [
      Shaam6111SettingsProvider,
      { getSettings: async () => ({ header: {}, taxAdjustmentOverrides: {} }) },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

describe('getShaam6111Data', () => {
  it("refuses a business without admin settings instead of using the session's", async () => {
    await expect(getShaam6111Data(injectorWith(null), REPORTED_BUSINESS, 2025)).rejects.toThrow(
      SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE,
    );
    expect(loadAnnualTaxData).not.toHaveBeenCalled();
  });
});
