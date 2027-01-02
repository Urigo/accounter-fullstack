import { describe, expect, it } from 'vitest';
import type { IsraeliCorporation } from '../../../app-providers/israeli-corporations-registry.js';
import { checkSnapshot } from '../checks.helper.js';
import { COMPANY_REGISTRY_VIEW, registryChanged, registryFacts, registryRows } from '../registry.helper.js';

const CORPORATION: IsraeliCorporation = {
  id: '510000009',
  kind: 'COMPANY',
  name: 'Example Software Ltd',
  englishName: null,
  status: 'Active',
  subStatus: null,
  corporationType: 'Private company',
  contactType: null,
  limitType: 'Limited',
  purpose: '  ',
  registrationDate: '2015-03-01',
  lastAnnualReport: 2025,
  isGovernmental: false,
  violations: null,
  address: { street: 'Example St', houseNumber: '1', city: 'Sampletown', zipCode: null, country: 'Israel' },
};

describe('registryFacts', () => {
  it('lists what the registrar holds and leaves out what it does not', () => {
    expect(registryFacts(CORPORATION)).toEqual([
      { key: 'registry_name', value: 'Example Software Ltd', validFrom: null },
      { key: 'registry_status', value: 'Active', validFrom: null },
      { key: 'registry_corporation_type', value: 'Private company', validFrom: null },
      { key: 'registry_limit_type', value: 'Limited', validFrom: null },
      { key: 'registry_registration_date', value: '2015-03-01', validFrom: null },
      { key: 'registry_last_annual_report', value: '2025', validFrom: null },
      { key: 'registry_address', value: 'Example St 1, Sampletown, Israel', validFrom: null },
    ]);
  });

  it('makes a snapshot that passes its own check', () => {
    expect(checkSnapshot(COMPANY_REGISTRY_VIEW, registryRows(CORPORATION, '2026-03-31')).passed).toBe(true);
  });
});

describe('registryChanged', () => {
  const stored = registryFacts(CORPORATION);

  it('is false for the same record, in any order', () => {
    expect(registryChanged([...stored].reverse(), registryFacts(CORPORATION))).toBe(false);
  });

  it('is true when a detail changed, appeared or went away', () => {
    expect(registryChanged(stored, registryFacts({ ...CORPORATION, status: 'In liquidation' }))).toBe(true);
    expect(registryChanged(stored, registryFacts({ ...CORPORATION, violations: 'Annual fee unpaid' }))).toBe(true);
    expect(registryChanged(stored, registryFacts({ ...CORPORATION, limitType: null }))).toBe(true);
  });
});
