import { describe, expect, it } from 'vitest';
import { countryCodeFromName } from '../country-codes.js';

describe('countryCodeFromName', () => {
  it.each([
    ['UNITED STATES', 'USA'],
    ['U.S.A.', 'USA'],
    ['United States of America', 'USA'],
    ['UNITED KINGDOM', 'GBR'],
    ['ENGLAND', 'GBR'],
    ['GERMANY', 'DEU'],
    ['Netherlands', 'NLD'],
    ['KOREA, REPUBLIC OF', 'KOR'],
    ['Czech Republic', 'CZE'],
    ['MADRID, SPAIN', 'ESP'],
    ['Côte d’Ivoire', 'CIV'],
    ['ISR', 'ISR'],
    ['slovenia', 'SVN'],
  ])('reads %s as %s', (name, code) => {
    expect(countryCodeFromName(name)).toBe(code);
  });

  it.each([null, '', '  ', 'ATLANTIS'])('knows no country in %j', name => {
    expect(countryCodeFromName(name)).toBeNull();
  });
});
