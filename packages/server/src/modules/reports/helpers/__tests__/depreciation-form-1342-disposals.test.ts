import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { depreciationCategoryRow } from '../../../../test-utils/depreciation-category-row.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DepreciationCategoriesProvider } from '../../../depreciation/providers/depreciation-categories.provider.js';
import { DepreciationDisposalsProvider } from '../../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../../depreciation/providers/depreciation.provider.js';
import type {
  IGetDepreciationDisposalsByIdsResult,
  IGetDepreciationRecordsByDatesResult,
} from '../../../depreciation/types.js';
import { buildForm1342, type Form1342, type Form1342Row } from '../depreciation-form-1342.helper.js';
import {
  getRoundedDepreciationReport,
  type RoundedDepreciationReportData,
} from '../depreciation-report-data.helper.js';

vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeTransactionsMeta: vi.fn(async () => ({ transactionsMinDebitDate: null })),
}));

/*
 * Form 1342 from stored assets and events, through the real depreciation engine. All data is
 * fictional. Amounts of a row are listed as the form prints them: columns 2, 3, 4, 7, 8, 9, 10.
 */

const OWNER_ID = 'owner-business';
const YEAR = 2025;

type Asset = {
  id: string;
  category?: 'equipment' | 'furniture';
  cost: number;
  activationDate: TimelessDateString;
  events?: IGetDepreciationDisposalsByIdsResult[];
};

function event(
  type: IGetDepreciationDisposalsByIdsResult['type'],
  date: TimelessDateString,
  cost: number,
  extra: Partial<IGetDepreciationDisposalsByIdsResult> = {},
): IGetDepreciationDisposalsByIdsResult {
  return {
    id: `${type}-${date}`,
    type,
    disposal_date: date,
    disposed_cost: String(cost),
    proceeds: '0',
    refund_mode: null,
    original_amount: null,
    original_currency: null,
    charge_id: null,
    created_at: new Date('2025-01-01T00:00:00.000Z'),
    ...extra,
  } as IGetDepreciationDisposalsByIdsResult;
}

const sale = (date: TimelessDateString, cost: number, proceeds: number) =>
  event('SALE', date, cost, { proceeds: String(proceeds) });
const writeOff = (date: TimelessDateString, cost: number) => event('WRITE_OFF', date, cost);
const refund = (
  date: TimelessDateString,
  cost: number,
  refund_mode: IGetDepreciationDisposalsByIdsResult['refund_mode'] = 'FROM_ACTIVATION',
) => event('COST_REFUND', date, cost, { refund_mode });

async function runForm(
  assets: Asset[],
  year = YEAR,
): Promise<{ form: Form1342; report: RoundedDepreciationReportData }> {
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) }],
    [
      DepreciationProvider,
      {
        getDepreciationRecordsByDates: async () =>
          assets.map(
            asset =>
              ({
                id: asset.id,
                activation_date: asset.activationDate,
                amount: String(asset.cost),
                asset_tax_category_id: null,
                category: asset.category ?? 'equipment',
                charge_id: `charge-${asset.id}`,
                currency: null,
                owner_id: OWNER_ID,
                type: 'GENERAL_AND_MANAGEMENT',
              }) as unknown as IGetDepreciationRecordsByDatesResult,
          ),
      },
    ],
    [
      DepreciationCategoriesProvider,
      {
        getAllDepreciationCategories: async () => [
          depreciationCategoryRow({ id: 'equipment', name: 'ציוד', percentage: '20' }),
          depreciationCategoryRow({ id: 'furniture', name: 'ריהוט', percentage: '7' }),
        ],
      },
    ],
    [
      DepreciationDisposalsProvider,
      {
        getDisposalsByDepreciationIdLoader: {
          load: async (id: string) => assets.find(asset => asset.id === id)?.events ?? [],
        },
      },
    ],
    [
      ChargesProvider,
      { getChargeByIdLoader: { load: async (id: string) => ({ id, user_description: id }) } },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  const report = await getRoundedDepreciationReport(injector, { year });
  return {
    report,
    form: buildForm1342(report, { name: 'Example Ltd' }, new Date('2026-03-01T10:15:00Z')),
  };
}

const AMOUNT_KEYS = [
  'originalCost',
  'yearChanges',
  'totalDepreciableCost',
  'yearDepreciation',
  'pastAccumulatedDepreciation',
  'totalDepreciation',
  'netValue',
] as const;

const amounts = (row: Form1342Row) => AMOUNT_KEYS.map(key => row[key]);
const roundedRate = (row: Form1342Row) =>
  row.claimedRate === null ? null : Number(row.claimedRate.toFixed(1));
const notes = (row: Form1342Row) =>
  row.notes.map(note => (note.code ? `${note.code} - ${note.text}` : note.text));

describe('form 1342 without a sale or write-off in the year', () => {
  // The snapshot was recorded from the code before disposals were shown gross. Do not update it for
  // a change to how disposals are shown: these years must not move.
  const ASSETS: Asset[] = [
    { id: 'full-year', cost: 10_000, activationDate: '2023-01-01' },
    { id: 'part-year', cost: 7333, activationDate: '2025-04-10' },
    { id: 'finishing', cost: 3001, activationDate: '2020-05-20' },
    { id: 'fully-depreciated', cost: 1500, activationDate: '2015-01-01' },
    {
      id: 'sold-in-part-last-year',
      cost: 10_000,
      activationDate: '2023-01-01',
      events: [sale('2024-06-30', 4000, 3000)],
    },
    {
      id: 'refund-from-activation',
      category: 'furniture',
      cost: 20_000,
      activationDate: '2022-03-15',
      events: [refund('2025-05-01', 2500)],
    },
    {
      id: 'refund-from-refund-date',
      category: 'furniture',
      cost: 8000,
      activationDate: '2024-01-01',
      events: [refund('2025-07-01', 1000, 'FROM_REFUND_DATE')],
    },
  ];

  it('prints every row as before, to the shekel, with no row under the grand total', async () => {
    const { form } = await runForm(ASSETS);
    expect(
      form.rows.map(row =>
        [
          row.kind,
          row.label ?? row.description,
          ...amounts(row),
          row.statutoryRate,
          row.claimedRate,
          ...notes(row),
        ].join(' | '),
      ),
    ).toMatchInlineSnapshot(`
      [
        "CATEGORY_HEADER | קבוצה 1 - ציוד |  |  |  |  |  |  |  | 20 | ",
        "ASSET | charge-fully-depreciated | 1500 |  | 1500 | 0 | 1500 | 1500 | 0 | 20 | 0 | הופחת כליל",
        "ASSET | charge-finishing | 3001 |  | 3001 | 231 | 2770 | 3001 | 0 | 20 | 7.697434188603798 | השלמת הפחתה",
        "ASSET | charge-full-year | 10000 |  | 10000 | 2000 | 4000 | 6000 | 4000 | 20 | 20",
        "ASSET | charge-sold-in-part-last-year | 6000 |  | 6000 | 1200 | 2400 | 3600 | 2400 | 20 | 20",
        "ASSET | charge-part-year |  | 7333 | 7333 | 1069 | 0 | 1069 | 6264 | 20 | 14.577935360698213 | חלק שנה (מ-10/04/2025)",
        "CATEGORY_TOTAL | סה"כ לקבוצה ציוד | 20501 | 7333 | 27834 | 4500 | 10670 | 15170 | 12664 |  | ",
        "CATEGORY_HEADER | קבוצה 2 - ריהוט |  |  |  |  |  |  |  | 7 | ",
        "ASSET | charge-refund-from-activation | 20000 | -2500 | 17500 | 1225 | 3430 | 4655 | 12845 | 7 | 7.000000000000001 | מ - מחיר מקורי לפני קיזוז ₪20,000",
        "ASSET | charge-refund-from-refund-date | 8000 | -1000 | 7000 | 525 | 560 | 1085 | 5915 | 7 | 7.5 | מ - מחיר מקורי לפני קיזוז ₪8,000",
        "CATEGORY_TOTAL | סה"כ לקבוצה ריהוט | 28000 | -3500 | 24500 | 1750 | 3990 | 5740 | 18760 |  | ",
        "GRAND_TOTAL | סה"כ כללי | 48501 | 3833 | 52334 | 6250 | 14660 | 20910 | 31424 |  | ",
      ]
    `);
    expect(form.totalYearDepreciation).toMatchInlineSnapshot(`6250`);
  });
});

describe('form 1342 in the year of a sale or write-off', () => {
  const asset = (events: Asset['events'], extra: Partial<Asset> = {}): Asset => ({
    id: 'asset',
    cost: 10_000,
    activationDate: '2023-01-01',
    events,
    ...extra,
  });
  const DISPOSED_LABEL = 'מזה: נכסים שנמכרו או נגרעו במהלך השנה, שאינם ביתרה לסוף השנה';

  /**
   * Checks what must hold on every form: the arithmetic of the column headings, totals that are
   * the sums of the printed rows, and a grand total that leads to the report's year-end balance
   */
  function expectConsistent({ form, report }: Awaited<ReturnType<typeof runForm>>) {
    const assetRows = form.rows.filter(row => row.kind === 'ASSET');
    const totals = form.rows.filter(row => row.kind === 'CATEGORY_TOTAL');
    const grandTotal = form.rows.find(row => row.kind === 'GRAND_TOTAL')!;
    const disposed = form.rows.find(row => row.kind === 'DISPOSED');
    for (const row of [...assetRows, ...totals, grandTotal]) {
      expect(row.yearChanges ?? 0).toBe(row.totalDepreciableCost! - (row.originalCost ?? 0));
      expect(row.totalDepreciation).toBe(row.yearDepreciation! + row.pastAccumulatedDepreciation!);
      expect(row.netValue).toBe(row.totalDepreciableCost! - row.totalDepreciation!);
    }
    for (const key of AMOUNT_KEYS) {
      const sum = (rows: Form1342Row[]) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
      for (const total of totals) {
        expect(total[key] ?? 0).toBe(
          sum(assetRows.filter(row => row.categoryNumber === total.categoryNumber)),
        );
      }
      expect(grandTotal[key] ?? 0).toBe(sum(assetRows));
    }
    expect([
      grandTotal.totalDepreciableCost! - (disposed?.totalDepreciableCost ?? 0),
      grandTotal.totalDepreciation! - (disposed?.totalDepreciation ?? 0),
      grandTotal.netValue! - (disposed?.netValue ?? 0),
    ]).toEqual([
      report.summary.totalDepreciableCosts,
      report.summary.totalDepreciation,
      report.summary.netValue,
    ]);
  }

  it.each<{
    name: string;
    asset: Asset;
    row: (number | null)[];
    rate: number;
    notes: string[];
    disposed: [cost: number, depreciation: number, netValue: number];
  }>([
    {
      name: 'a full sale',
      asset: asset([sale('2025-06-30', 10_000, 5000)]),
      row: [10_000, null, 10_000, 992, 4000, 4992, 5008],
      rate: 9.9,
      notes: ['מכ - נמכר בתאריך 30/06/2025 בתמורה לסך של ₪5,000'],
      disposed: [10_000, 4992, 5008],
    },
    {
      name: 'a partial sale',
      asset: asset([sale('2025-06-30', 4000, 3000)]),
      row: [10_000, null, 10_000, 1597, 4000, 5597, 4403],
      rate: 16,
      notes: ['מכ - נמכר חלק מהנכס, בעלות של ₪4,000, בתאריך 30/06/2025 בתמורה לסך של ₪3,000'],
      disposed: [4000, 1997, 2003],
    },
    {
      name: 'a large partial sale late in the year, where the net rate was 184.7%',
      asset: asset([sale('2025-11-30', 9000, 3000)]),
      row: [10_000, null, 10_000, 1847, 4000, 5847, 4153],
      rate: 18.5,
      notes: ['מכ - נמכר חלק מהנכס, בעלות של ₪9,000, בתאריך 30/11/2025 בתמורה לסך של ₪3,000'],
      disposed: [9000, 5247, 3753],
    },
    {
      name: 'bought and sold in the same year: nothing in column 8',
      asset: asset([sale('2025-08-01', 10_000, 8000)], { activationDate: '2025-02-01' }),
      row: [null, 10_000, 10_000, 997, 0, 997, 9003],
      rate: 10,
      notes: ['מכ - נמכר בתאריך 01/08/2025 בתמורה לסך של ₪8,000', 'חלק שנה (מ-01/02/2025)'],
      disposed: [10_000, 997, 9003],
    },
    {
      name: 'a partial sale and a cost refund: only the refund is a change of the year',
      asset: asset([sale('2025-06-30', 4000, 3000), refund('2025-09-30', 1000)]),
      row: [10_000, -1000, 9000, 1397, 3600, 4997, 4003],
      rate: 15.5,
      notes: [
        'מכ - נמכר חלק מהנכס, בעלות של ₪4,000, בתאריך 30/06/2025 בתמורה לסך של ₪3,000',
        'מ - מחיר מקורי לפני קיזוז ₪10,000',
      ],
      disposed: [4000, 1997, 2003],
    },
    {
      name: 'a partial sale, then a refund of all that was left: the sale is still of a part',
      asset: asset([
        sale('2025-03-31', 4000, 3000),
        refund('2025-09-30', 6000, 'FROM_REFUND_DATE'),
      ]),
      row: [10_000, -6000, 4000, 1095, 702, 1797, 2203],
      rate: 27.4,
      notes: [
        'מכ - נמכר חלק מהנכס, בעלות של ₪4,000, בתאריך 31/03/2025 בתמורה לסך של ₪3,000',
        'מ - מחיר מקורי לפני קיזוז ₪10,000',
      ],
      disposed: [4000, 1797, 2203],
    },
    {
      name: 'a refund, then a sale of all that was left: a full sale',
      asset: asset([
        refund('2025-03-31', 1000, 'FROM_REFUND_DATE'),
        sale('2025-06-30', 9000, 3000),
      ]),
      row: [10_000, -1000, 9000, 942, 4000, 4942, 4058],
      rate: 10.5,
      notes: [
        'מכ - נמכר בתאריך 30/06/2025 בתמורה לסך של ₪3,000',
        'מ - מחיר מקורי לפני קיזוז ₪10,000',
      ],
      disposed: [9000, 4942, 4058],
    },
    {
      name: 'a full write-off',
      asset: asset([writeOff('2025-06-30', 10_000)]),
      row: [10_000, null, 10_000, 992, 4000, 4992, 5008],
      rate: 9.9,
      notes: ['גר - נגרע בתאריך 30/06/2025'],
      disposed: [10_000, 4992, 5008],
    },
    {
      name: 'the rest of an asset sold in part in an earlier year is a full sale',
      asset: asset([sale('2024-06-30', 4000, 3000), sale('2025-06-30', 6000, 2000)]),
      row: [6000, null, 6000, 595, 2400, 2995, 3005],
      rate: 9.9,
      notes: ['מכ - נמכר בתאריך 30/06/2025 בתמורה לסך של ₪2,000'],
      disposed: [6000, 2995, 3005],
    },
    {
      name: 'an asset fully depreciated in earlier years',
      asset: asset([sale('2025-06-30', 10_000, 500)], { activationDate: '2015-01-01' }),
      row: [10_000, null, 10_000, 0, 10_000, 10_000, 0],
      rate: 0,
      notes: ['מכ - נמכר בתאריך 30/06/2025 בתמורה לסך של ₪500', 'הופחת כליל'],
      disposed: [10_000, 10_000, 0],
    },
  ])('$name', async ({ asset, row, rate, notes: expectedNotes, disposed }) => {
    const result = await runForm([
      asset,
      { id: 'other', category: 'furniture', cost: 3000, activationDate: '2024-03-01' },
    ]);
    const assetRow = result.form.rows.find(r => r.id.endsWith('-asset'))!;
    expect(amounts(assetRow)).toEqual(row);
    expect(roundedRate(assetRow)).toBe(rate);
    expect(notes(assetRow)).toEqual(expectedNotes);

    const last = result.form.rows.at(-1)!;
    expect([last.kind, last.label]).toEqual(['DISPOSED', DISPOSED_LABEL]);
    const [cost, depreciation, netValue] = disposed;
    expect(amounts(last)).toEqual([null, null, cost, null, null, depreciation, netValue]);
    expectConsistent(result);
  });

  it('two disposals with agorot: the costs in the notes add up to the row of what left', async () => {
    // 1,000.40 + 1,000.40 is 2,001 in whole shekels, though each alone rounds to 1,000
    const result = await runForm([
      asset([sale('2025-03-31', 1000.4, 700), writeOff('2025-10-31', 1000.4)]),
    ]);
    expect(notes(result.form.rows.find(row => row.kind === 'ASSET')!)).toEqual([
      'מכ - נמכר חלק מהנכס, בעלות של ₪1,000, בתאריך 31/03/2025 בתמורה לסך של ₪700',
      'גר - נגרע חלק מהנכס, בעלות של ₪1,001, בתאריך 31/10/2025',
    ]);
    expect(result.form.rows.at(-1)).toMatchObject({ kind: 'DISPOSED', totalDepreciableCost: 2001 });
    expectConsistent(result);
  });

  it('several disposed assets in several categories', async () => {
    const result = await runForm([
      asset([sale('2025-06-30', 4000, 3000)]),
      { ...asset([writeOff('2025-02-10', 777)]), id: 'desk', category: 'furniture', cost: 2345 },
      { ...asset([refund('2025-05-05', 500, 'FROM_REFUND_DATE')]), id: 'refunded' },
      { ...asset([]), id: 'kept', activationDate: '2025-04-04' },
    ]);
    expect(result.form.rows.at(-1)).toMatchObject({ kind: 'DISPOSED', totalDepreciableCost: 4777 });
    expectConsistent(result);
  });

  it('the year after: what left is gone from the opening cost, and there is no row for it', async () => {
    const result = await runForm([asset([sale('2025-06-30', 4000, 3000)])], YEAR + 1);
    const assetRow = result.form.rows.find(row => row.kind === 'ASSET')!;
    expect(amounts(assetRow)).toEqual([6000, null, 6000, 1200, 3600, 4800, 1200]);
    expect(assetRow.notes).toEqual([]);
    expect(result.form.rows.at(-1)!.kind).toBe('GRAND_TOTAL');
    expectConsistent(result);

    const soldInFull = await runForm([asset([sale('2025-06-30', 10_000, 3000)])], YEAR + 1);
    expect(soldInFull.form.rows.map(row => row.kind)).toEqual(['GRAND_TOTAL']);
  });
});
