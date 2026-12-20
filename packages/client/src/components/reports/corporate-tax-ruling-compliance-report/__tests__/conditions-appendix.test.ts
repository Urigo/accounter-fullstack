import { describe, expect, it } from 'vitest';
import { conditionsAppendixCsv } from '../conditions-appendix.js';

describe('conditionsAppendixCsv', () => {
  const condition = {
    rule: 'Local development expenses (in Israel, outside development area A) should be less than 15% of R&D expenses',
    numerator: { raw: 1200 },
    denominator: { raw: 10000 },
    ratio: { formatted: '12.00%' },
    isCompliant: true,
    excludedAreaAAmount: { raw: 1000 },
    base: [
      {
        counterpartyName: 'Supplier A',
        amount: { raw: 1000 },
        city: 'Example City',
        country: 'ISR',
        developmentArea: 'AREA_A',
        developmentAreaSource: 'CITY',
        developmentAreaNote: null,
        inBase: false,
      },
      {
        counterpartyName: 'Supplier, "B"',
        amount: { raw: 1200 },
        city: null,
        country: 'ISR',
        developmentArea: 'OUTSIDE_AREA_A',
        developmentAreaSource: 'OVERRIDE',
        developmentAreaNote: 'Invoice address',
        developmentAreaSetBy: 'reviewer@example.com',
        developmentAreaSetAt: '2025-06-01T10:00:00.000Z',
        inBase: true,
      },
    ],
  };

  it('names the area A list and lists each condition with its base', () => {
    const lines = conditionsAppendixCsv(2025, [condition], '2024-2027: the published list').split(
      '\n',
    );
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Development area A list,2024-2027: the published list');
    expect(lines[2]).toContain(',Total,');
    expect(lines[2]).toContain('1200.00,10000.00,12.00%,Met');
    expect(lines[3]).toContain(
      'Supplier A,Example City,ISR,Development area A,City match,,,,,No,1000.00',
    );
    expect(lines[4]).toContain('"Supplier, ""B"""');
    expect(lines[4]).toContain(
      'Israel, outside area A",Set by hand,Invoice address,reviewer@example.com,2025-06-01,,Yes,1200.00',
    );
  });

  it('says when no list covers the year', () => {
    expect(conditionsAppendixCsv(2023, []).split('\n')[0]).toBe(
      'Development area A list,None loaded for 2023: areas are unknown unless set by hand',
    );
  });
});
