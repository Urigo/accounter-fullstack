import { describe, expect, it } from 'vitest';
import { applyReport1322Change } from '../report-1322-settings.helper.js';
import { DEFAULT_REPORT_1322_SETTINGS, type Report1322Settings } from '../report-1322.helper.js';
import { typedCells } from './typed-cells.js';

/** A made-up sale of 10 units: bought for 1,000 and sold for 1,300, before the index of 1.1 */
const input: Parameters<typeof applyReport1322Change>[2] = {
  sales: [
    {
      id: 'a',
      security: 'Made-up fund',
      date: '2025-02-01',
      turnover: 1300,
      taxWithheld: false,
      foreignIssuer: null,
      account: { bank: 12, branch: 600, account: 100_000 },
      lots: [
        {
          id: 'a/1',
          quantity: 10,
          purchaseDate: '2024-02-01',
          cost: 1000,
          purchaseCommission: 0,
          indexRatio: 1.1,
          consideration: 1300,
          saleCommission: 0,
        },
      ],
    },
  ],
  turnover: { firstHalf: 1300, secondHalf: 0 } as Parameters<
    typeof applyReport1322Change
  >[2]['turnover'],
};
const apply = (from: Report1322Settings, change: Parameters<typeof applyReport1322Change>[1]) =>
  applyReport1322Change(from, change, input);
/** The typed values alone, without what they were typed over */
const valuesOf = ({ cellOverrides }: Report1322Settings) =>
  Object.fromEntries(Object.entries(cellOverrides).map(([cellId, { value }]) => [cellId, value]));

const stored: Report1322Settings = {
  withholdingRule: 'ALL_WITHHELD',
  foreignAssetRule: 'BY_ISSUER',
  cellOverrides: typedCells({ 'form:LOCAL-H1:63': '100', 'row:sale:1:loss': '5' }),
};

const cells = (cellId: string, value: string | null) =>
  valuesOf(apply(DEFAULT_REPORT_1322_SETTINGS, { cells: [{ cellId, value }] }));

describe('applyReport1322Change', () => {
  it('changes only what is sent', () => {
    expect(apply(stored, {})).toEqual(stored);
    expect(apply(stored, { foreignAssetRule: 'NONE_FOREIGN' })).toEqual({
      ...stored,
      foreignAssetRule: 'NONE_FOREIGN',
    });
    expect(apply(stored, { withholdingRule: null })).toEqual(stored);
  });

  it('adds, replaces and clears typed values, without touching the stored settings', () => {
    const changed = apply(stored, {
      cells: [
        { cellId: 'form:LOCAL-H1:63', value: ' 0200 ' },
        { cellId: 'row:sale:1:loss', value: null },
        { cellId: 'sale:sale:withheld', value: 'true' },
      ],
    });
    expect(valuesOf(changed)).toEqual({
      'form:LOCAL-H1:63': '200',
      'sale:sale:withheld': 'true',
    });
    expect(valuesOf(stored)).toEqual({ 'form:LOCAL-H1:63': '100', 'row:sale:1:loss': '5' });
  });

  it('stores what each value was typed over, and leaves the earlier ones as they were', () => {
    const first = apply(DEFAULT_REPORT_1322_SETTINGS, {
      cells: [
        { cellId: 'row:a/1:originalPrice', value: '900' },
        { cellId: 'sale:a:foreignAsset', value: 'false' },
      ],
    });
    expect(first.cellOverrides).toEqual({
      'row:a/1:originalPrice': { value: '900', replaced: { computed: '1000', quantity: 10 } },
      // the bank did not say
      'sale:a:foreignAsset': { value: 'false', replaced: { computed: null, quantity: null } },
    });

    const second = apply(first, {
      cells: [
        { cellId: 'row:a/1:realGain', value: '7' },
        { cellId: 'form:LOCAL-H1:13', value: '8' },
      ],
    });
    expect(second.cellOverrides).toEqual({
      ...first.cellOverrides,
      // 1,300 - 900 × 1.1, from the price typed before
      'row:a/1:realGain': { value: '7', replaced: { computed: '310', quantity: 10 } },
      // the total of the lines, with the gain typed in the same save
      'form:LOCAL-H1:13': { value: '8', replaced: { computed: '7', quantity: null } },
    });
  });

  it.each([
    ['row:a:1:purchaseDate', '2024-02-29'],
    ['row:a:1:indexRatio', '1.0525'],
    ['form:FOREIGN-H2:forms867Count', '2'],
    ['form:LOCAL-WITHHELD:reit', 'false'],
  ])('takes %s = %s', (cellId, value) => {
    expect(cells(cellId, value)).toEqual({ [cellId]: value });
  });

  it.each([
    'form:X:63',
    'form:LOCAL-H1',
    'form:LOCAL-H1:12',
    'form:LOCAL-H1:toString',
    'row:a:1:adjustedPrice',
    'sale:a:reit',
    'other:a:63',
    '',
  ])('refuses the cell "%s", to type in and to clear', cellId => {
    expect(() => cells(cellId, '1')).toThrow('have no cell');
    expect(() => cells(cellId, null)).toThrow('have no cell');
  });

  it.each([
    ['form:LOCAL-H1:63', '-1', 'not an amount'],
    ['form:LOCAL-H1:63', '1.5', 'not an amount'],
    ['form:LOCAL-H1:63', '', 'not an amount'],
    ['form:LOCAL-H1:63', '9999999999999', 'not an amount'],
    ['form:LOCAL-H1:forms867Count', '1000', 'not a count'],
    ['row:a:1:indexRatio', '0.99', 'not an index ratio'],
    ['row:a:1:purchaseDate', '2025-02-29', 'not a date'],
    ['sale:a:withheld', 'yes', 'not an answer'],
  ])('refuses %s = "%s"', (cellId, value, message) => {
    expect(() => cells(cellId, value)).toThrow(message);
  });

  it('refuses more typed values than a year of sales can need', () => {
    const many = Array.from({ length: 5001 }, (_, index) => ({
      cellId: `row:${index}:1:loss`,
      value: '1',
    }));
    expect(() => apply(DEFAULT_REPORT_1322_SETTINGS, { cells: many })).toThrow(
      'up to 5000',
    );
  });
});
