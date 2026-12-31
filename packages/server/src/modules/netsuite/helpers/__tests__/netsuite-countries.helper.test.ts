import { describe, expect, it } from 'vitest';
import { CountryCode } from '../../../../shared/enums.js';
import { countryOfNetSuiteId, netSuiteCountryId } from '../netsuite-countries.helper.js';

describe('countries in NetSuite', () => {
  it.each([
    ['AND', '1'],
    ['CAN', '37'],
    ['DEU', '57'],
    ['GBR', '77'],
    ['ISR', '103'],
    ['USA', '230'],
    ['SSD', '253'],
  ])('%s is number %s', (countryCode, id) => {
    expect(netSuiteCountryId(countryCode)).toBe(id);
    expect(countryOfNetSuiteId(id)).toBe(countryCode);
  });

  it('knows a number for every country of Accounter, each its own', () => {
    const ids = Object.values(CountryCode).map(netSuiteCountryId);
    expect(ids).not.toContain(null);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('knows nothing of what is not a country', () => {
    expect(netSuiteCountryId(null)).toBeNull();
    expect(netSuiteCountryId('XYZ')).toBeNull();
    expect(countryOfNetSuiteId(null)).toBeNull();
    expect(countryOfNetSuiteId('999')).toBeNull();
  });
});
