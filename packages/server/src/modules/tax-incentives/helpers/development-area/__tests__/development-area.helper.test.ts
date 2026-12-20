import { describe, expect, it } from 'vitest';
import { AREA_A_2024_2027 } from '../area-a-localities.data.js';
import {
  areaAListForYear,
  deriveSubcontractorArea,
  normalizeLocalityName,
} from '../development-area.helper.js';
import type { AreaAList } from '../development-area.types.js';

// Locality names below are public names from the published lists; the businesses are invented.
const inIsrael = (city: string | null) => ({ country: 'ISR', city });

describe('normalizeLocalityName', () => {
  it('reads two spellings of a name as one', () => {
    expect(normalizeLocalityName("BE'ER SHEVA")).toBe(normalizeLocalityName('Beer  Sheva'));
    expect(normalizeLocalityName('קריית שמונה')).toBe(normalizeLocalityName('קרית שמונה'));
    expect(normalizeLocalityName('TEL AVIV - YAFO')).toBe('tel aviv yafo');
  });
});

describe('deriveSubcontractorArea', () => {
  it('finds an area A locality by its Hebrew or English name', () => {
    for (const city of ['באר שבע', "Be'er Sheva", 'Beer Sheva', 'שדרות']) {
      expect(deriveSubcontractorArea(inIsrael(city), 2025)).toMatchObject({
        area: 'AREA_A',
        source: 'CITY',
      });
    }
  });

  it('finds a locality outside area A in the locality register', () => {
    for (const city of ['תל אביב', 'Tel Aviv', 'Haifa', 'רמת גן']) {
      expect(deriveSubcontractorArea(inIsrael(city), 2025)).toMatchObject({
        area: 'OUTSIDE_AREA_A',
        source: 'CITY',
      });
    }
  });

  it('does not guess', () => {
    // no city
    expect(deriveSubcontractorArea(inIsrael(null), 2025).area).toBe('UNKNOWN');
    // not a locality of the register
    expect(deriveSubcontractorArea(inIsrael('Example Town'), 2025)).toMatchObject({
      area: 'UNKNOWN',
      source: 'NONE',
    });
    // Jerusalem is in area A only for high-technology enterprises
    expect(deriveSubcontractorArea(inIsrael('Jerusalem'), 2025).explanation).toMatch(
      /high-technology/,
    );
    // a year no published list covers
    expect(deriveSubcontractorArea(inIsrael('באר שבע'), 2023)).toMatchObject({
      area: 'UNKNOWN',
      explanation: expect.stringMatching(/2023/),
    });
  });

  it('marks a business outside Israel as abroad', () => {
    expect(deriveSubcontractorArea({ country: 'USA', city: 'Example City' }, 2025).area).toBe(
      'ABROAD',
    );
  });

  it('lets an area set by a person win, with its note', () => {
    expect(
      deriveSubcontractorArea(inIsrael('Tel Aviv'), 2025, { area: 'AREA_A', note: 'Note' }),
    ).toEqual({ area: 'AREA_A', source: 'OVERRIDE', matchedLocality: null, explanation: 'Note' });
  });

  it('reads a list for the years it covers', () => {
    const list: AreaAList = {
      fromYear: 2030,
      toYear: 2031,
      source: 'test',
      entries: [{ code: null, name: 'תל אביב', scope: 'LOCALITY' }],
    };
    expect(areaAListForYear(2030, [list])).toBe(list);
    expect(areaAListForYear(2029, [list])).toBeNull();
    expect(deriveSubcontractorArea(inIsrael('Tel Aviv'), 2030, null, [list]).area).toBe('AREA_A');
    expect(deriveSubcontractorArea(inIsrael('Tel Aviv'), 2029, null, [list]).area).toBe('UNKNOWN');
  });
});

describe('AREA_A_2024_2027', () => {
  it('holds every row of the publication', () => {
    expect(AREA_A_2024_2027).toHaveLength(693);
    expect(AREA_A_2024_2027.filter(entry => entry.scope === 'LOCALITY')).toHaveLength(523);
  });
});
