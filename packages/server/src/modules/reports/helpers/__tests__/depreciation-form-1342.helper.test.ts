import { depreciationCategoryRow } from '../../../../test-utils/depreciation-category-row.js';
import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { IGetDepreciationDisposalsByIdsResult } from '../../../depreciation/types.js';
import {
  buildForm1342,
  buildForm1342Representative,
  FORM_1342_RATE_REASONS,
  type Form1342,
  type Form1342BusinessInput,
  type Form1342Row,
} from '../depreciation-form-1342.helper.js';
import type {
  RoundedDepreciationReportAmounts,
  RoundedDepreciationReportAssetRecord,
  RoundedDepreciationReportData,
  RoundedDepreciationReportSummaryRecord,
} from '../depreciation-report-data.helper.js';

/* ------------------------------------------ fixtures ------------------------------------------ */

const YEAR = 2024;

type AssetInput = {
  id: string;
  description?: string;
  purchaseDate?: TimelessDateString;
  activationDate: TimelessDateString;
  rate: number;
  claimedRate?: number;
  originalCost: number;
  additions?: number;
  disposedCost?: number;
  refundedCost?: number;
  yearDepreciation: number;
  pastDepreciation: number;
  disposedDepreciation?: number;
  disposals?: IGetDepreciationDisposalsByIdsResult[];
  costRefunds?: IGetDepreciationDisposalsByIdsResult[];
};

/** An asset row as `roundDepreciationReport` returns it: 0 optional amounts are null */
function asset(input: AssetInput): RoundedDepreciationReportAssetRecord {
  const additions = input.additions ?? 0;
  const disposedCost = input.disposedCost ?? 0;
  const refundedCost = input.refundedCost ?? 0;
  const disposedDepreciation = input.disposedDepreciation ?? 0;
  const totalDepreciableCosts = input.originalCost + additions - disposedCost - refundedCost;
  const totalDepreciation = input.pastDepreciation + input.yearDepreciation - disposedDepreciation;
  return {
    id: input.id,
    chargeId: `charge-${input.id}`,
    description: input.description ?? input.id,
    purchaseDate: input.purchaseDate ?? input.activationDate,
    activationDate: input.activationDate,
    statutoryDepreciationRate: input.rate,
    claimedDepreciationRate: input.claimedRate ?? input.rate,
    originalCost: input.originalCost || null,
    reportYearDelta: additions || null,
    reportYearDisposedCost: disposedCost || null,
    reportYearRefundedCost: refundedCost || null,
    totalDepreciableCosts,
    reportYearClaimedDepreciation: input.yearDepreciation,
    pastYearsAccumulatedDepreciation: input.pastDepreciation,
    reportYearDisposedDepreciation: disposedDepreciation || null,
    reportYearDepreciationCorrection: null,
    totalDepreciation,
    netValue: totalDepreciableCosts - totalDepreciation,
    reportYearDisposalProceeds: null,
    reportYearDisposalGainLoss: null,
    disposals: input.disposals ?? [],
    costRefunds: input.costRefunds ?? [],
  };
}

function event(
  id: string,
  type: IGetDepreciationDisposalsByIdsResult['type'],
  date: TimelessDateString,
  proceeds = '0',
): IGetDepreciationDisposalsByIdsResult {
  return {
    id,
    type,
    disposal_date: date,
    proceeds,
    refund_mode: null,
  } as IGetDepreciationDisposalsByIdsResult;
}

const SUMMED_KEYS = [
  'originalCost',
  'reportYearDelta',
  'reportYearDisposedCost',
  'reportYearRefundedCost',
  'totalDepreciableCosts',
  'reportYearClaimedDepreciation',
  'pastYearsAccumulatedDepreciation',
  'reportYearDisposedDepreciation',
  'reportYearDepreciationCorrection',
  'totalDepreciation',
  'netValue',
  'reportYearDisposalProceeds',
  'reportYearDisposalGainLoss',
] as const satisfies readonly (keyof RoundedDepreciationReportAmounts)[];

function summary(
  id: string,
  rows: readonly RoundedDepreciationReportAmounts[],
): RoundedDepreciationReportSummaryRecord {
  const total = { id } as RoundedDepreciationReportSummaryRecord;
  for (const key of SUMMED_KEYS) {
    const sum = rows.reduce((acc, row) => acc + (row[key] ?? 0), 0);
    (total as Record<string, number | null>)[key] = sum;
  }
  return total;
}

function report(
  categories: { id: string; name: string; percentage: string; records: RoundedDepreciationReportAssetRecord[] }[],
): RoundedDepreciationReportData {
  const groups = categories.map(({ id, name, percentage, records }) => ({
    id: `entity-${id}-${YEAR}`,
    category: depreciationCategoryRow({ id, name, percentage }),
    records,
    summary: summary(`entity-${id}-${YEAR}`, records),
  }));
  return {
    id: `entity-${YEAR}`,
    ownerId: 'entity',
    year: YEAR,
    categories: groups,
    summary: summary(
      `entity-${YEAR}`,
      groups.map(group => group.summary),
    ),
  };
}

// Computers, 33%
const partYear = asset({
  id: 'part-year',
  description: 'iphone for dotan',
  activationDate: '2024-10-09',
  rate: 33,
  claimedRate: 7.9,
  originalCost: 0,
  additions: 225_780,
  yearDepreciation: 17_853,
  pastDepreciation: 0,
});
const fullYear = asset({
  id: 'full-year',
  description: 'Apple Macbook pro',
  purchaseDate: '2022-08-03',
  activationDate: '2022-09-02',
  rate: 33,
  originalCost: 11_367,
  yearDepreciation: 3751,
  pastDepreciation: 4822,
});
const finishing = asset({
  id: 'finishing',
  activationDate: '2021-09-01',
  rate: 33,
  claimedRate: 3.3,
  originalCost: 1000,
  yearDepreciation: 100,
  pastDepreciation: 900,
});
const sold = asset({
  id: 'sold',
  activationDate: '2022-01-01',
  rate: 33,
  claimedRate: 16.5,
  originalCost: 5000,
  disposedCost: 5000,
  yearDepreciation: 825,
  pastDepreciation: 3300,
  disposedDepreciation: 4125,
  // the 2023 event is outside the report year: no note for it
  disposals: [
    event('sale', 'SALE', '2024-06-30', '1234567.6'),
    event('old-sale', 'SALE', '2023-02-01', '10'),
  ],
});

// Furniture, 12.5%
const writtenOff = asset({
  id: 'written-off',
  activationDate: '2020-01-01',
  rate: 12.5,
  claimedRate: 7.3,
  originalCost: 2000,
  disposedCost: 1000,
  yearDepreciation: 146,
  pastDepreciation: 1000,
  disposedDepreciation: 520,
  disposals: [event('write-off', 'WRITE_OFF', '2024-03-01')],
});
const refunded = asset({
  id: 'refunded',
  activationDate: '2023-01-01',
  rate: 12.5,
  originalCost: 10_000,
  refundedCost: 2000,
  yearDepreciation: 1000,
  pastDepreciation: 1250,
  costRefunds: [event('refund', 'COST_REFUND', '2024-05-01')],
});
const reduced = asset({
  id: 'reduced',
  activationDate: '2022-01-01',
  rate: 12.5,
  claimedRate: 10,
  originalCost: 8000,
  yearDepreciation: 800,
  pastDepreciation: 1600,
});
const fullyDepreciated = asset({
  id: 'fully-depreciated',
  activationDate: '2010-01-01',
  rate: 12.5,
  claimedRate: 0,
  originalCost: 1667,
  yearDepreciation: 0,
  pastDepreciation: 1667,
});
const roundingOnly = asset({
  id: 'rounding-only',
  activationDate: '2021-01-01',
  rate: 12.5,
  originalCost: 50,
  yearDepreciation: 6,
  pastDepreciation: 18,
});

const REPORT = report([
  {
    id: 'computers',
    name: 'מחשבים',
    percentage: '33',
    records: [partYear, fullYear, finishing, sold],
  },
  {
    id: 'furniture',
    name: 'ריהוט',
    percentage: '12.5',
    records: [writtenOff, refunded, reduced, fullyDepreciated, roundingOnly],
  },
]);

const BUSINESS: Form1342BusinessInput = {
  name: 'Accounter Ltd',
  hebrewName: 'אקאונטר בע"מ',
  governmentId: '515123456',
  taxAssessingOffice: 'תל אביב 4',
  taxRepresentativeName: 'דניאל ויצמן',
  taxRepresentativeLicense: '123349',
};

const GENERATED_AT = new Date('2025-03-01T10:15:00Z');

function form(overrides: Partial<Form1342BusinessInput> = {}, at = GENERATED_AT): Form1342 {
  return buildForm1342(REPORT, { ...BUSINESS, ...overrides }, at);
}

function row(result: Form1342, id: string): Form1342Row {
  const found = result.rows.find(r => r.id === id || r.id.endsWith(`-${id}`));
  if (!found) {
    throw new Error(`no row ${id}`);
  }
  return found;
}

const boughtAndSold = asset({
  id: 'bought-and-sold',
  activationDate: '2024-02-01',
  rate: 33,
  originalCost: 0,
  additions: 3000,
  disposedCost: 1000,
  yearDepreciation: 500,
  pastDepreciation: 0,
  disposedDepreciation: 100,
  disposals: [event('partial-sale', 'SALE', '2024-08-01', '900')],
});

function singleAssetForm(record: RoundedDepreciationReportAssetRecord): Form1342 {
  return buildForm1342(
    report([{ id: 'c', name: 'c', percentage: String(record.statutoryDepreciationRate), records: [record] }]),
    BUSINESS,
    GENERATED_AT,
  );
}

/* -------------------------------------------- tests -------------------------------------------- */

describe('buildForm1342', () => {
  const result = form();
  const amountRows = result.rows.filter(r => r.kind !== 'CATEGORY_HEADER');

  describe('arithmetic', () => {
    it.each(amountRows.map(r => [r.id, r] as const))('row %s: 3 = 4 − 2, 7 + 8 = 9, 10 = 4 − 9', (_, r) => {
      const col2 = r.originalCost ?? 0;
      const col3 = r.yearChanges ?? 0;
      expect(col3).toBe(r.totalDepreciableCost! - col2);
      expect(r.yearDepreciation! + r.pastAccumulatedDepreciation!).toBe(r.totalDepreciation);
      expect(r.netValue).toBe(r.totalDepreciableCost! - r.totalDepreciation!);
    });

    it("col 10 matches the report's own rounded net value", () => {
      for (const record of REPORT.categories.flatMap(group => group.records)) {
        expect(row(result, record.id).netValue).toBe(record.netValue);
      }
      expect(result.rows.at(-1)!.netValue).toBe(REPORT.summary.netValue);
    });

    it('leaves col 2 and col 3 empty when 0', () => {
      expect(row(result, 'part-year')).toMatchObject({ originalCost: null, yearChanges: 225_780 });
      expect(row(result, 'full-year')).toMatchObject({ originalCost: 11_367, yearChanges: null });
      expect(row(result, 'sold')).toMatchObject({
        originalCost: 5000,
        yearChanges: -5000,
        totalDepreciableCost: 0,
      });
    });

    it('col 6 is the effective rate col 7 / col 4, unrounded, and null without a cost', () => {
      expect(row(result, 'full-year').claimedRate).toBeCloseTo((3751 / 11_367) * 100, 10);
      expect(row(result, 'part-year').claimedRate).toBeCloseTo((17_853 / 225_780) * 100, 10);
      expect(row(result, 'sold').claimedRate).toBeNull();
      expect(row(result, 'full-year').statutoryRate).toBe(33);
      expect(row(result, 'reduced').statutoryRate).toBe(12.5);
    });

    it('category totals are the category summaries, and they foot to their rows', () => {
      for (const kind of ['CATEGORY_TOTAL'] as const) {
        for (const total of result.rows.filter(r => r.kind === kind)) {
          const assets = result.rows.filter(
            r => r.kind === 'ASSET' && r.categoryNumber === total.categoryNumber,
          );
          for (const key of [
            'totalDepreciableCost',
            'yearDepreciation',
            'pastAccumulatedDepreciation',
            'totalDepreciation',
            'netValue',
          ] as const) {
            expect(total[key]).toBe(assets.reduce((sum, r) => sum + (r[key] ?? 0), 0));
          }
          expect(total.statutoryRate).toBeNull();
          expect(total.claimedRate).toBeNull();
        }
      }
      const computersTotal = row(result, 'entity-computers-2024-total');
      expect(computersTotal.totalDepreciableCost).toBe(
        REPORT.categories[0].summary.totalDepreciableCosts,
      );
      expect(computersTotal.originalCost).toBe(REPORT.categories[0].summary.originalCost);
    });

    it('the grand total is the report summary and the total box is its col 7', () => {
      const grand = result.rows.at(-1)!;
      const categoryTotals = result.rows.filter(r => r.kind === 'CATEGORY_TOTAL');
      expect(grand.totalDepreciableCost).toBe(REPORT.summary.totalDepreciableCosts);
      expect(grand.yearDepreciation).toBe(
        categoryTotals.reduce((sum, r) => sum + r.yearDepreciation!, 0),
      );
      expect(result.totalYearDepreciation).toBe(grand.yearDepreciation);
      expect(result.totalYearDepreciation).toBe(REPORT.summary.reportYearClaimedDepreciation);
    });
  });

  describe('rows', () => {
    it('lists, per category, a heading, its assets and its total, then the grand total', () => {
      expect(result.rows.map(r => [r.kind, r.label ?? r.description])).toEqual([
        ['CATEGORY_HEADER', 'קבוצה 1 - מחשבים'],
        ['ASSET', 'iphone for dotan'],
        ['ASSET', 'Apple Macbook pro'],
        ['ASSET', 'finishing'],
        ['ASSET', 'sold'],
        ['CATEGORY_TOTAL', 'סה"כ לקבוצה מחשבים'],
        ['CATEGORY_HEADER', 'קבוצה 2 - ריהוט'],
        ['ASSET', 'written-off'],
        ['ASSET', 'refunded'],
        ['ASSET', 'reduced'],
        ['ASSET', 'fully-depreciated'],
        ['ASSET', 'rounding-only'],
        ['CATEGORY_TOTAL', 'סה"כ לקבוצה ריהוט'],
        ['GRAND_TOTAL', 'סה"כ כללי'],
      ]);
    });

    it('leaves assets in a 0% category off the form and out of the grand total', () => {
      const trademarks = report([
        { id: 'computers', name: 'מחשבים', percentage: '33', records: [fullYear] },
        {
          id: 'trademarks',
          name: 'סימני מסחר',
          percentage: '0',
          records: [
            asset({
              id: 'trademark',
              activationDate: '2024-01-01',
              rate: 0,
              originalCost: 148_000,
              yearDepreciation: 0,
              pastDepreciation: 0,
            }),
          ],
        },
      ]);

      const result = buildForm1342(trademarks, BUSINESS, GENERATED_AT);

      expect(result.rows.some(row => row.description === 'trademark')).toBe(false);
      expect(result.rows.some(row => row.label?.includes('סימני מסחר'))).toBe(false);
      expect(result.rows.at(-1)!.totalDepreciableCost).toBe(11_367);
      expect(result.totalYearDepreciation).toBe(3751);
    });

    it('numbers the categories from 1 and gives the heading only its statutory rate', () => {
      const headers = result.rows.filter(r => r.kind === 'CATEGORY_HEADER');
      expect(headers.map(r => [r.categoryNumber, r.statutoryRate])).toEqual([
        [1, 33],
        [2, 12.5],
      ]);
      expect(headers[0]).toMatchObject({
        totalDepreciableCost: null,
        yearDepreciation: null,
        claimedRate: null,
        notes: [],
      });
      expect(row(result, 'reduced').categoryNumber).toBe(2);
      expect(result.rows.at(-1)!.categoryNumber).toBeNull();
    });

    it('fills col 1 of asset rows with the description and ISO dates', () => {
      expect(row(result, 'full-year')).toMatchObject({
        label: null,
        description: 'Apple Macbook pro',
        purchaseDate: '2022-08-03',
        activationDate: '2022-09-02',
      });
    });

    it('leaves off categories without assets, and numbers the printed ones 1..N', () => {
      const withEmpty = buildForm1342(
        report([
          { id: 'empty-first', name: 'ריק', percentage: '50', records: [] },
          { id: 'computers', name: 'מחשבים', percentage: '33', records: [fullYear] },
          { id: 'empty-middle', name: 'ריק 2', percentage: '20', records: [] },
          { id: 'furniture', name: 'ריהוט', percentage: '12.5', records: [reduced] },
        ]),
        BUSINESS,
        GENERATED_AT,
      );
      expect(withEmpty.rows.map(r => [r.kind, r.categoryNumber, r.label ?? r.description])).toEqual([
        ['CATEGORY_HEADER', 1, 'קבוצה 1 - מחשבים'],
        ['ASSET', 1, 'Apple Macbook pro'],
        ['CATEGORY_TOTAL', 1, 'סה"כ לקבוצה מחשבים'],
        ['CATEGORY_HEADER', 2, 'קבוצה 2 - ריהוט'],
        ['ASSET', 2, 'reduced'],
        ['CATEGORY_TOTAL', 2, 'סה"כ לקבוצה ריהוט'],
        ['GRAND_TOTAL', null, 'סה"כ כללי'],
      ]);
      expect(withEmpty.rows.at(-1)!.totalDepreciableCost).toBe(11_367 + 8000);
    });

    it('row IDs are unique', () => {
      expect(new Set(result.rows.map(r => r.id)).size).toBe(result.rows.length);
    });
  });

  describe('notes', () => {
    it('sale: מכ with the date and the proceeds, rounded with thousands separators', () => {
      expect(row(result, 'sold').notes).toEqual([
        { code: 'מכ', text: 'נמכר בתאריך 30/06/2024 בתמורה לסך של ₪1,234,568' },
      ]);
    });

    it('write-off: גר with the date, and no rate reason', () => {
      expect(row(result, 'written-off').notes).toEqual([
        { code: 'גר', text: 'נגרע בתאריך 01/03/2024' },
      ]);
    });

    it('cost refund: מ with col 4 plus the refunded cost', () => {
      expect(row(result, 'refunded').notes).toEqual([
        { code: 'מ', text: 'מחיר מקורי לפני קיזוז ₪10,000' },
      ]);
    });

    it('part year: from the activation date', () => {
      expect(row(result, 'part-year').notes).toEqual([
        { code: null, text: 'חלק שנה (מ-09/10/2024)' },
      ]);
    });

    it('reduced rate', () => {
      expect(row(result, 'reduced').notes).toEqual([
        { code: null, text: FORM_1342_RATE_REASONS.REDUCED_RATE },
      ]);
      expect(FORM_1342_RATE_REASONS.REDUCED_RATE).toBe('שיעור מופחת');
    });

    it('finishing depreciation', () => {
      expect(row(result, 'finishing').notes).toEqual([{ code: null, text: 'השלמת הפחתה' }]);
    });

    it('fully depreciated in earlier years', () => {
      expect(row(result, 'fully-depreciated').notes).toEqual([{ code: null, text: 'הופחת כליל' }]);
    });

    it('no note when the rates match, or differ only by whole-shekel rounding', () => {
      expect(row(result, 'full-year').notes).toEqual([]);
      // 6 / 50 = 12.0% against 12.5%, on a full year at the statutory rate
      expect(row(result, 'rounding-only').claimedRate).toBeCloseTo(12, 10);
      expect(row(result, 'rounding-only').notes).toEqual([]);
    });

    it('a part-year asset sold in the year gets both notes', () => {
      expect(row(singleAssetForm(boughtAndSold), 'bought-and-sold').notes).toEqual([
        { code: 'מכ', text: 'נמכר בתאריך 01/08/2024 בתמורה לסך של ₪900' },
        { code: null, text: 'חלק שנה (מ-01/02/2024)' },
      ]);
    });

    it('a sale and a cost refund in the same year: sale note, then מ at the cost before the refund offset', () => {
      const soldAndRefunded = asset({
        id: 'sold-and-refunded',
        activationDate: '2022-01-01',
        rate: 12.5,
        originalCost: 10_000,
        disposedCost: 3000,
        refundedCost: 1000,
        yearDepreciation: 900,
        pastDepreciation: 2500,
        disposedDepreciation: 900,
        disposals: [event('sale-before-refund', 'SALE', '2024-02-01', '2500')],
        costRefunds: [event('refund-after-sale', 'COST_REFUND', '2024-09-01')],
      });
      const r = row(singleAssetForm(soldAndRefunded), 'sold-and-refunded');
      // col 4 = 10,000 − 3,000 − 1,000 = 6,000; X = 6,000 + 1,000 (the sale stays deducted)
      expect(r.totalDepreciableCost).toBe(6000);
      expect(r.notes).toEqual([
        { code: 'מכ', text: 'נמכר בתאריך 01/02/2024 בתמורה לסך של ₪2,500' },
        { code: 'מ', text: 'מחיר מקורי לפני קיזוז ₪7,000' },
      ]);
    });

    it('orders several disposals by date, whatever order they come in', () => {
      const twoEvents = asset({
        id: 'two-events',
        activationDate: '2022-01-01',
        rate: 33,
        originalCost: 3000,
        disposedCost: 3000,
        yearDepreciation: 100,
        pastDepreciation: 1980,
        disposedDepreciation: 2080,
        disposals: [
          event('later', 'WRITE_OFF', '2024-11-01'),
          event('earlier', 'SALE', '2024-04-01', '500'),
        ],
      });
      expect(row(singleAssetForm(twoEvents), 'two-events').notes.map(n => n.code)).toEqual([
        'מכ',
        'גר',
      ]);
    });
  });

  describe('disposed assets: current net presentation (pending a decision; pinned on purpose)', () => {
    it('bought and partly sold in the year: col 3 is net of the sale and col 8 is negative', () => {
      expect(row(singleAssetForm(boughtAndSold), 'bought-and-sold')).toMatchObject({
        originalCost: null,
        yearChanges: 2000, // 3,000 bought − 1,000 sold
        totalDepreciableCost: 2000,
        yearDepreciation: 500,
        pastAccumulatedDepreciation: -100, // col 9 (400) − col 7 (500)
        totalDepreciation: 400, // 500 − 100 left with the sold part
        netValue: 1600,
      });
      expect(row(singleAssetForm(boughtAndSold), 'bought-and-sold').claimedRate).toBeCloseTo(25, 10);
    });

    it('a prior-year asset partly sold: col 3 is minus the sold cost, col 9 after the sold part', () => {
      const partlySold = asset({
        id: 'partly-sold',
        activationDate: '2022-01-01',
        rate: 20,
        originalCost: 10_000,
        disposedCost: 4000,
        yearDepreciation: 1200,
        pastDepreciation: 3000,
        disposedDepreciation: 1200,
        disposals: [event('part-sale', 'SALE', '2024-07-01', '3000')],
      });
      expect(row(singleAssetForm(partlySold), 'partly-sold')).toMatchObject({
        originalCost: 10_000,
        yearChanges: -4000,
        totalDepreciableCost: 6000,
        yearDepreciation: 1200,
        pastAccumulatedDepreciation: 1800, // col 9 − col 7, not the opening 3,000
        totalDepreciation: 3000, // 3,000 + 1,200 − 1,200 left with the sold part
        netValue: 3000,
        notes: [{ code: 'מכ', text: 'נמכר בתאריך 01/07/2024 בתמורה לסך של ₪3,000' }],
      });
      // 1,200 / 6,000
      expect(row(singleAssetForm(partlySold), 'partly-sold').claimedRate).toBeCloseTo(20, 10);
    });

    it('fully sold: col 4 is 0 and col 6 is empty', () => {
      expect(row(result, 'sold')).toMatchObject({
        yearChanges: -5000,
        totalDepreciableCost: 0,
        totalDepreciation: 0,
        pastAccumulatedDepreciation: -825,
        claimedRate: null,
      });
    });
  });

  describe('header', () => {
    it('takes the Hebrew name, government ID, year and assessing office', () => {
      expect(result.header).toEqual({
        taxFileNumber: '515123456',
        name: 'אקאונטר בע"מ',
        taxYear: 2024,
        assessingOffice: 'תל אביב 4',
      });
    });

    it('falls back to the name without a Hebrew name, and leaves a missing office null', () => {
      expect(form({ hebrewName: null, taxAssessingOffice: null }).header).toMatchObject({
        name: 'Accounter Ltd',
        assessingOffice: null,
      });
      expect(form({ hebrewName: '  ', taxAssessingOffice: '' }).header).toMatchObject({
        name: 'Accounter Ltd',
        assessingOffice: null,
      });
      expect(form({ governmentId: null }).header.taxFileNumber).toBeNull();
    });
  });

  describe('representative', () => {
    it('name and licence', () => {
      expect(buildForm1342Representative('דניאל ויצמן', '123349')).toEqual({
        name: 'דניאל ויצמן',
        license: '123349',
        line: 'שם המייצג לזיהוי בלבד: רו"ח דניאל ויצמן מ.ר. 123349',
      });
      expect(result.footer.representative.line).toBe(
        'שם המייצג לזיהוי בלבד: רו"ח דניאל ויצמן מ.ר. 123349',
      );
    });

    it('drops the licence part when only the licence is missing', () => {
      expect(buildForm1342Representative('דניאל ויצמן', ' ')).toEqual({
        name: 'דניאל ויצמן',
        license: null,
        line: 'שם המייצג לזיהוי בלבד: רו"ח דניאל ויצמן',
      });
    });

    it('has no line without a name', () => {
      expect(buildForm1342Representative(null, '123349')).toEqual({
        name: null,
        license: '123349',
        line: null,
      });
      expect(form({ taxRepresentativeName: undefined }).footer.representative.line).toBeNull();
    });
  });

  describe('generated at', () => {
    it.each([
      // winter (UTC+2): 22:30 UTC on 31 Dec is already 1 Jan in Jerusalem
      ['2024-12-31T22:30:00Z', '01/01/2025', '00:30'],
      ['2024-12-31T21:59:00Z', '31/12/2024', '23:59'],
      // summer (UTC+3)
      ['2024-07-01T21:05:00Z', '02/07/2024', '00:05'],
      ['2024-07-01T20:59:00Z', '01/07/2024', '23:59'],
      ['2025-03-01T10:15:00Z', '01/03/2025', '12:15'],
    ])('%s is %s %s in Asia/Jerusalem', (iso, date, time) => {
      const { footer } = form({}, new Date(iso));
      expect(footer.generatedAt).toEqual(new Date(iso));
      expect(footer.generatedDate).toBe(date);
      expect(footer.generatedTime).toBe(time);
      expect(footer.generatedLine).toBe(`הופק בתאריך ${date} בשעה ${time} ע"י מערכת אקאונטר`);
    });

    it('labels the stamp', () => {
      expect(result.footer).toMatchObject({
        generatedDateLabel: 'הופק בתאריך',
        generatedTimeLabel: 'בשעה',
        generatedBy: 'ע"י מערכת אקאונטר',
      });
    });
  });

  describe('static content', () => {
    it('has the template texts', () => {
      expect(result.texts).toMatchObject({
        formNumber: 'טופס 1342 (יא)',
        ordinance: 'פקודת מס הכנסה',
        regulations: 'תקנות מס הכנסה (פחת)',
        assessingOfficeLabel: 'משרד פקיד השומה:',
        taxFileNumberLabel: 'מספר תיק:',
        nameLabel: 'שם:',
        taxYearLabel: 'שנת המס:',
        totalDepreciationLabel: 'סה"כ פחת',
        representativeLabel: 'שם המייצג לזיהוי בלבד:',
      });
      expect(result.texts.subtitle).toMatch(/^פרטים על נכסים שניתן לתבוע עבורם פחת/);
      expect(result.texts.groupHeadings).toEqual([
        { label: 'פרטי הנכסים ומחירם', firstColumn: 1, lastColumn: 4 },
        { label: 'הפחת', firstColumn: 5, lastColumn: 9 },
        { label: 'יתרה להפחתה', firstColumn: 10, lastColumn: 10 },
        { label: 'הערות', firstColumn: 11, lastColumn: 11 },
      ]);
    });

    it('has 11 columns with their formula hints, and col 1 has three sub-columns', () => {
      expect(result.columns.map(c => c.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      expect(
        result.columns.filter(c => c.formulaHint).map(c => [c.number, c.formulaHint]),
      ).toEqual([
        [4, '(טור 2+3)'],
        [7, '(טור 4x6)'],
        [9, '(טור 7+8)'],
        [10, '(טור 4-9)'],
      ]);
      expect(result.columns[0].subColumns).toEqual([
        { key: 'DESCRIPTION', label: 'רשימת הנכסים ותיאורם' },
        { key: 'PURCHASE_DATE', label: 'תאריך הרכישה או השינוי' },
        { key: 'ACTIVATION_DATE', label: 'תאריך הפעלת הנכס' },
      ]);
      expect(result.columns.slice(1).every(c => c.subColumns === null)).toBe(true);
    });

    it('has the column instructions and the whole notes key', () => {
      expect(result.footer.instructionsHeading).toBe("הנחיות לטור מס'");
      expect(result.footer.instructions.map(i => i.column)).toEqual([1, 3, 4, 6]);
      expect(result.footer.instructions.map(i => i.label)).toEqual([
        'טור 1',
        'טור 3',
        'טור 4',
        'טור 6',
      ]);
      expect(result.footer.notesKeyHeading).toBe('מפתח הערות');
      expect(result.footer.notesKey.map(n => n.code)).toEqual(['*', 'מכ', 'גר', 'מ', 'רה', 'מע']);
    });
  });
});
