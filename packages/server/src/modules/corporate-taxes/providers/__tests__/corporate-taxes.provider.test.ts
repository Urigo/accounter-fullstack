import { describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { CorporateTaxesProvider } from '../corporate-taxes.provider.js';

const PRIMARY_ID = '6f1d2c3b-0000-4000-8000-0000000000aa';
const OTHER_ID = '6f1d2c3b-0000-4000-8000-0000000000bb';

const rate = (corporate_id: string, date: string, tax_rate: number) => ({
  corporate_id,
  date,
  tax_rate,
});

function makeProvider() {
  const provider = new CorporateTaxesProvider(
    {} as TenantAwareDBClient,
    {
      getAuthContext: async () => ({ tenant: { businessId: PRIMARY_ID } }),
    } as unknown as AuthContextProvider,
  );
  const getAllCorporateTaxes = vi.spyOn(provider, 'getAllCorporateTaxes').mockImplementation(
    async (corporateId: string) =>
      (
        [
          rate(PRIMARY_ID, '2020-01-01', 0.23),
          rate(OTHER_ID, '2020-01-01', 0.23),
          rate(OTHER_ID, '2022-01-01', 0.2),
        ] as never[]
      ).filter((r: { corporate_id: string }) => r.corporate_id === corporateId),
  );
  return { provider, getAllCorporateTaxes };
}

describe('CorporateTaxesProvider.getCorporateTaxesByOwnerAndDateLoader', () => {
  it('reads the requested owner, not the primary tenant', async () => {
    const { provider } = makeProvider();
    const [forOther, forPrimary] = await Promise.all([
      provider.getCorporateTaxesByOwnerAndDateLoader.load({
        corporateId: OTHER_ID,
        date: '2023-01-01' as TimelessDateString,
      }),
      provider.getCorporateTaxesByOwnerAndDateLoader.load({
        corporateId: PRIMARY_ID,
        date: '2023-01-01' as TimelessDateString,
      }),
    ]);
    expect(forOther?.tax_rate).toBe(0.2);
    expect(forPrimary?.tax_rate).toBe(0.23);
  });

  it('picks the latest rate on or before the date, and none before the first', async () => {
    const { provider } = makeProvider();
    const load = (date: string) =>
      provider.getCorporateTaxesByOwnerAndDateLoader.load({
        corporateId: OTHER_ID,
        date: date as TimelessDateString,
      });
    expect((await load('2021-12-31'))?.tax_rate).toBe(0.23);
    expect((await load('2022-01-01'))?.tax_rate).toBe(0.2);
    expect(await load('2019-12-31')).toBeUndefined();
  });

  it('accepts an uppercase owner id', async () => {
    const { provider, getAllCorporateTaxes } = makeProvider();
    const result = await provider.getCorporateTaxesByOwnerAndDateLoader.load({
      corporateId: OTHER_ID.toUpperCase(),
      date: '2023-01-01' as TimelessDateString,
    });
    expect(result?.tax_rate).toBe(0.2);
    expect(getAllCorporateTaxes).toHaveBeenCalledWith(OTHER_ID);
  });
});
