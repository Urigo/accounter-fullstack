import { describe, expect, it } from 'vitest';
import { conditionsAppendixCsv } from '../conditions-appendix.js';

describe('conditionsAppendixCsv', () => {
  it('lists each condition with the counterparties of its base', () => {
    const csv = conditionsAppendixCsv(2025, [
      {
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
            developmentAreaNote: null,
            inBase: false,
          },
          {
            counterpartyName: 'Supplier, "B"',
            amount: { raw: 1200 },
            city: null,
            country: 'ISR',
            developmentArea: 'UNKNOWN',
            developmentAreaNote: 'No city is recorded for the business.',
            inBase: true,
          },
        ],
      },
    ]);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain(',Total,');
    expect(lines[1]).toContain('1200.00,10000.00,12.00%,Met');
    expect(lines[2]).toContain('Supplier A,Example City,ISR,Development area A,,No,1000.00');
    expect(lines[3]).toContain('"Supplier, ""B"""');
    expect(lines[3]).toContain('Unknown,No city is recorded for the business.,Yes,1200.00');
  });
});
