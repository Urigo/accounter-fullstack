import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COUNTRIES_ABROAD, printedCountryName } from '../countries.js';

// the client's program does not include the server's files, so the table is read as text
const serverTable = readFileSync(
  path.resolve(
    import.meta.dirname,
    '../../../../../../../server/src/shared/helpers/country-codes.ts',
  ),
  'utf8',
);

describe('COUNTRIES_ABROAD', () => {
  it('is what the server takes', () => {
    const ofServer = new Set([...serverTable.matchAll(/: '([A-Z]{2})',/g)].map(match => match[1]!));
    expect(ofServer.delete('IL')).toBe(true);
    expect([...COUNTRIES_ABROAD].sort()).toEqual([...ofServer].sort());
  });

  it('has a Hebrew name for each', () => {
    const unnamed = COUNTRIES_ABROAD.filter(code => !/[א-ת]/.test(printedCountryName(code)));
    expect(unnamed).toEqual([]);
  });
});
