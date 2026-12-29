import { describe, expect, it } from 'vitest';
import {
  buildForms1322,
  offsetCurrentLosses,
  splitShekels,
  type Report1322Sale,
} from '../form-1322.helper.js';
import { buildForm1325Row, type SoldLot } from '../form-1325.helper.js';
import { parseCellValue } from '../../../reports/helpers/typed-cells.helper.js';
import { CellOverrides, cellKind } from '../report-1322-cells.helper.js';
import { typedCells } from './typed-cells.js';

/* All values are made up. */

const lotOf = (overrides: Partial<SoldLot> = {}): SoldLot => ({
  id: 'sale/buy',
  quantity: 10,
  purchaseDate: '2023-03-01',
  cost: 1000,
  purchaseCommission: 10,
  indexRatio: 1.05,
  consideration: 1200,
  saleCommission: 20,
  ...overrides,
});
const saleHead = { id: 'sale', security: 'MOCK (US0000000001)', date: '2025-03-10' } as const;
const rowOf = (lot: Partial<SoldLot> = {}, values: Record<string, string> = {}) =>
  buildForm1325Row(saleHead, lotOf(lot), new CellOverrides(typedCells(values)));

describe('form 1325 row', () => {
  it('adds the purchase commission to the price, links it and takes the sale commission off', () => {
    expect(rowOf()).toMatchObject({
      originalPrice: 1010,
      indexRatio: 1.05,
      // 1010 × 1.05 = 1060.5, rounded
      adjustedPrice: 1061,
      consideration: 1180,
      realGain: 119,
      loss: 0,
      overridden: [],
    });
  });

  it('does not index a loss', () => {
    expect(rowOf({ consideration: 900 })).toMatchObject({
      consideration: 880,
      realGain: 0,
      loss: 130,
    });
  });

  it('has neither gain nor loss when only the index ate the gain', () => {
    // 1035 is above the price paid, 1010, and below the linked one, 1061
    expect(rowOf({ consideration: 1055 })).toMatchObject({ realGain: 0, loss: 0 });
  });

  it('counts a fall of the index as no rise', () => {
    expect(rowOf({ indexRatio: 0.98 })).toMatchObject({
      indexRatio: 1,
      adjustedPrice: 1010,
      realGain: 170,
      loss: 0,
    });
  });

  it('derives the rest of the line from typed cells', () => {
    const unknown = { purchaseDate: null, cost: null, purchaseCommission: 0, indexRatio: null };
    expect(rowOf(unknown)).toMatchObject({ adjustedPrice: null, realGain: null, loss: null });
    expect(
      rowOf(unknown, {
        'row:sale/buy:purchaseDate': '2022-01-05',
        'row:sale/buy:originalPrice': '800',
        'row:sale/buy:indexRatio': '1.1',
      }),
    ).toMatchObject({
      purchaseDate: '2022-01-05',
      adjustedPrice: 880,
      realGain: 300,
      loss: 0,
      overridden: ['purchaseDate', 'originalPrice', 'indexRatio'],
    });
  });

  it('lets a typed loss stand', () => {
    expect(rowOf({ consideration: 900 }, { 'row:sale/buy:loss': '50' })).toMatchObject({
      loss: 50,
      overridden: ['loss'],
    });
  });
});

const saleOf = (id: string, overrides: Partial<Report1322Sale> = {}): Report1322Sale => ({
  id,
  security: 'MOCK',
  date: '2025-02-01',
  turnover: 1200,
  taxWithheld: false,
  foreignIssuer: false,
  account: { bank: 12, branch: 600, account: 111_111 },
  lots: [
    lotOf({ id: `${id}/buy`, purchaseCommission: 0, saleCommission: 0, indexRatio: 1 }),
  ],
  ...overrides,
});
const soldFor = (id: string, consideration: number) => ({
  turnover: consideration,
  lots: [
    lotOf({
      id: `${id}/buy`,
      purchaseCommission: 0,
      saleCommission: 0,
      indexRatio: 1,
      consideration,
    }),
  ],
});
/** A half's turnover, as code 029 rounds it */
const turnoverOf = (sales: Report1322Sale[], half: 'H1' | 'H2') =>
  Math.round(
    sales
      .filter(sale => (sale.date < '2025-07-01' ? 'H1' : 'H2') === half)
      .reduce((total, sale) => total + sale.turnover, 0),
  );
const BY_DEFAULT = { withholding: 'BY_SALE', foreignAsset: 'BY_ISSUER' } as const;
const formsOf = (
  sales: Report1322Sale[],
  {
    rules = BY_DEFAULT,
    values = {},
  }: {
    rules?: Parameters<typeof buildForms1322>[0]['rules'];
    values?: Record<string, string>;
  } = {},
) =>
  buildForms1322({
    sales,
    rules,
    overrides: new CellOverrides(typedCells(values)),
    turnover: { firstHalf: turnoverOf(sales, 'H1'), secondHalf: turnoverOf(sales, 'H2') },
  });

describe('forms 1322', () => {
  const sales = [
    saleOf('h2', { date: '2025-07-01' }),
    saleOf('h1', { date: '2025-06-30' }),
    saleOf('withheld', { taxWithheld: true, date: '2025-08-01' }),
    saleOf('abroad', { foreignIssuer: true }),
  ];

  it('makes a form for each kind of sale, and none for a kind with no sales', () => {
    expect(
      formsOf(sales).map(form => [
        form.key,
        form.transactionSymbol,
        form.rows.map(row => row.saleId),
      ]),
    ).toEqual([
      ['LOCAL-WITHHELD', 60, ['withheld']],
      ['LOCAL-H1', 65, ['h1']],
      ['LOCAL-H2', 65, ['h2']],
      ['FOREIGN-H1', 65, ['abroad']],
    ]);
    expect(formsOf([])).toEqual([]);
  });

  it("follows the year's rules, and a sale's own answer before them", () => {
    expect(
      formsOf(sales, {
        rules: { withholding: 'ALL_WITHHELD', foreignAsset: 'NONE_FOREIGN' },
        values: { 'sale:abroad:foreignAsset': 'true', 'sale:h2:withheld': 'false' },
      }).map(form => [form.key, form.rows.map(row => row.saleId)]),
    ).toEqual([
      ['LOCAL-WITHHELD', ['h1', 'withheld']],
      ['LOCAL-H2', ['h2']],
      ['FOREIGN-WITHHELD', ['abroad']],
    ]);
  });

  it('lists the sales in the order they were made', () => {
    const [form] = formsOf([
      saleOf('b', { date: '2025-05-01' }),
      saleOf('c', { date: '2025-01-15' }),
      saleOf('a', { date: '2025-05-01' }),
    ]);
    expect(form!.rows.map(row => row.saleId)).toEqual(['c', 'a', 'b']);
  });

  it('totals the lines and offsets the losses of one form with the gains of another', () => {
    const [first, second] = formsOf([
      saleOf('gain', soldFor('gain', 1300)),
      saleOf('loss', { ...soldFor('loss', 550), date: '2025-09-01' }),
    ]);
    expect(first).toMatchObject({
      gain: 300,
      totalLoss: 0,
      currentLossOffset: 300,
      taxableIncome: 0,
      salesTotal: 1300,
      lossesCarriedForward: 0,
    });
    expect(second).toMatchObject({
      gain: 0,
      totalLoss: 450,
      currentLossOffset: 0,
      taxableIncome: 0,
      salesTotal: 550,
      lossesCarriedForward: 150,
    });
  });

  it('takes the typed offsets off the gain', () => {
    const [form] = formsOf([saleOf('gain', soldFor('gain', 1300))], {
      values: {
        'form:LOCAL-H1:63': '100',
        'form:LOCAL-H1:85': '40',
        'form:LOCAL-H1:87': '10',
        'form:LOCAL-H1:reit': 'true',
      },
    });
    expect(form).toMatchObject({
      gain: 300,
      carriedLossOffset: 100,
      otherCapitalLossOffset: 40,
      businessLossOffset: 10,
      taxableIncome: 150,
      transactionSymbol: 64,
      overridden: ['reit', '63', '85', '87'],
    });
  });

  it('splits the turnover of code 029 between the fields 56, to the shekel', () => {
    const totals = (sales: Report1322Sale[]) => formsOf(sales).map(form => form.salesTotal);
    // each would round up to 101, and 029 is 201
    expect(
      totals([
        saleOf('local', { turnover: 100.5 }),
        saleOf('abroad', { turnover: 100.5, foreignIssuer: true }),
      ]),
    ).toEqual([101, 100]);
    // a form of withheld tax has sales of both halves, and 029 rounds each half on its own
    expect(
      totals([
        saleOf('first', { turnover: 10.4, taxWithheld: true }),
        saleOf('second', { turnover: 10.4, taxWithheld: true, date: '2025-08-01' }),
        saleOf('other', { turnover: 20.4, date: '2025-08-02' }),
      ]),
    ).toEqual([21, 20]); // 10 of the first half, and 31 of the second in two parts
  });

  it('names each account tax was withheld in once', () => {
    const other = { bank: 12, branch: 601, account: 222_222 };
    const [form] = formsOf([
      saleOf('a', { taxWithheld: true }),
      saleOf('b', { taxWithheld: true }),
      saleOf('c', { taxWithheld: true, account: other }),
    ]);
    expect(form!.withholdingAccounts).toEqual([
      { bank: 12, branch: 600, account: 111_111 },
      other,
    ]);
  });
});

describe('splitShekels', () => {
  it.each([
    [0, [], []],
    [201, [100.5, 100.5], [101, 100]],
    [3, [1.6, 0.4, 1.2], [2, 0, 1]],
    [1, [0.2, 0, 0.3], [0, 0, 1]],
    [300, [100, 200], [100, 200]],
  ])('splits %d into %j as %j', (total, exact, parts) => {
    expect(splitShekels(total, exact)).toEqual(parts);
  });

  it('comes to the total for any amounts', () => {
    for (let count = 1; count <= 40; count += 1) {
      const exact = Array.from({ length: count }, (_, index) => (index * 7919 + count) / 97);
      const total = Math.round(exact.reduce((sum, part) => sum + part, 0));
      const parts = splitShekels(total, exact);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(total);
      expect(parts.every((part, index) => Math.abs(part - exact[index]!) <= 1)).toBe(true);
    }
  });
});

describe('offsetCurrentLosses', () => {
  it("offsets a loss abroad against gains abroad before Israel's", () => {
    expect(
      offsetCurrentLosses([
        { foreign: false, gain: 100, loss: 0 },
        { foreign: true, gain: 0, loss: 90 },
        { foreign: true, gain: 70, loss: 0 },
      ]),
    ).toEqual([
      { offset: 20, lossLeft: 0 },
      { offset: 0, lossLeft: 0 },
      { offset: 70, lossLeft: 0 },
    ]);
  });
});

describe('cells', () => {
  it('knows a cell by its id', () => {
    expect(cellKind('row:sale/buy/2:originalPrice')).toBe('AMOUNT');
    expect(cellKind('form:LOCAL-H1:56')).toBe('AMOUNT');
    expect(cellKind('sale:id:withheld')).toBe('BOOLEAN');
    for (const id of ['form:LOCAL-H1:57', 'row:x:toString', 'sale:withheld', 'other:x:loss']) {
      expect(cellKind(id)).toBeNull();
    }
  });

  it('refuses a value its cell cannot hold', () => {
    expect(parseCellValue('AMOUNT', ' 1200 ')).toBe(1200);
    expect(parseCellValue('DATE', '2024-02-29')).toBe('2024-02-29');
    expect(parseCellValue('RATIO', '1.0345')).toBe(1.0345);
    expect(parseCellValue('BOOLEAN', 'false')).toBe(false);
    expect(parseCellValue('AMOUNT', '-5')).toBeNull();
    expect(parseCellValue('AMOUNT', '12.5')).toBeNull();
    expect(parseCellValue('DATE', '2025-02-29')).toBeNull();
    expect(parseCellValue('RATIO', '0.9')).toBeNull();
    expect(parseCellValue('BOOLEAN', 'yes')).toBeNull();
  });

  it('says which typed values nothing used', () => {
    const overrides = new CellOverrides(
      typedCells({ 'form:LOCAL-H1:63': '1', 'row:gone:loss': '2' }),
    );
    overrides.number('form:LOCAL-H1:63');
    expect(overrides.unusedCellIds()).toEqual(['row:gone:loss']);
  });
});
