/**
 * Where everything goes on the official form 1214, in points from a page's top left corner. The
 * positions were measured on the lines of the blank PDFs in `templates/`. Every position belongs to a
 * tax year (`BOXES`). What two editions have in common is written once and named in both, so an
 * edition that moves it gets its own.
 */
import type { FormBox } from '@accounter/tax-form-pdf';

/** A box; with `cells`, one that is divided into a cell for each digit */
export interface FieldBox extends FormBox {
  cells?: number;
}

export interface Tick {
  /** The value of the field that ticks the box */
  value: string;
  box: FormBox;
  /** The box beside the item's number, ticked as well: a yes to an item that also asks yes or no */
  item?: FormBox;
}

export interface Form1214Boxes {
  /** Fields of record 1000 that are written */
  fields: Readonly<Record<string, FieldBox>>;
  /** Fields of record 1000 that tick a box, with the box of each answer */
  ticks: Readonly<Record<string, readonly Tick[]>>;
  /** Dates, written between the slashes the form prints */
  dates: Readonly<Record<string, { day: FormBox; month: FormBox; year: FormBox }>>;
  codes: Readonly<Record<string, FieldBox>>;
  /** Code 278 holds the bank and the branch, and the form has a box for each */
  bank: FieldBox;
  branch: FieldBox;
  /** Part ג: a row for each related company */
  relatedCompanyRows: ReadonlyArray<Readonly<Record<string, FieldBox>>>;
  /** Part ד: a row for each shareholder */
  shareholderRows: ReadonlyArray<Readonly<Record<string, FieldBox>>>;
  /** The first signatory's name, in the directors' declaration */
  signatory: FormBox;
  /** The company's file number, repeated at the top of the pages after the first */
  pageFileNumbers: readonly FormBox[];
}

const box = (
  page: number,
  [x0, x1]: readonly [number, number],
  [top, bottom]: readonly [number, number],
  cells?: number,
): FieldBox => ({ page, x0, x1, top, bottom, ...(cells === undefined ? {} : { cells }) });

/** The room for a tick, from the top left corner of its printed box: an X reaches a bit over it */
const tick = (value: string, top: number, x: number): Tick => ({
  value,
  box: box(1, [x - 2, x + 8.1], [top - 1, top + 6.8]),
});

const yesNo = (top: number, yes: number, no: number): readonly Tick[] => [
  tick('1', top, yes),
  tick('2', top, no),
];

// ---- page 1 ----

/** The boxes of the items in the form's right column stand in one line */
const ITEM_X = 524.2;
const item = (top: number): readonly Tick[] => [tick('1', top, ITEM_X)];
/** An item that has its own box and asks yes or no: a yes ticks both, a no only its own */
const itemYesNo = (top: number, yes: number, no: number): readonly Tick[] => [
  { ...tick('1', top, yes), item: tick('1', top, ITEM_X).box },
  tick('2', top, no),
];

const slashed = (
  [left, first, second, right]: readonly [number, number, number, number],
  rows: readonly [number, number],
) => ({
  day: box(1, [left, first], rows),
  month: box(1, [first + 2, second + 1], rows),
  year: box(1, [second + 2, right], rows),
});

/** Parts ב and ה, the same in both editions */
const COMPANY_AND_PREPARER: Form1214Boxes['fields'] = {
  'declarations.familyCompany.representativeFileNumber': box(1, [257.5, 358.3], [107, 118.5], 9),
  'company.fileNumber': box(1, [319.1, 474.9], [356.5, 369], 9),
  'company.registeredName': box(1, [269, 524], [379.5, 391.5]),
  // the form prints the leading 9 in the first cell
  'company.withholdingFileNumber': box(1, [411.7, 524.2], [402, 413.5], 8),
  'company.vatFileNumber': box(1, [268.6, 396.9], [402, 413.5], 9),
  'company.occupationDescription': box(1, [250, 544], [424, 435.5]),
  'company.mailingAddress': box(1, [30, 249], [342.5, 354]),
  'company.businessAddress': box(1, [30, 249], [363.5, 374.5]),
  'company.booksAddress': box(1, [30, 249], [384, 395]),
  'company.email': box(1, [30, 249], [404.5, 415.7]),
  'company.phone.prefix': box(1, [140, 165], [424.5, 435.7]),
  'company.phone.number': box(1, [166, 249], [424.5, 435.7]),
  'company.fax.prefix': box(1, [30, 54.8], [424.5, 435.7]),
  'company.fax.number': box(1, [55.5, 139], [424.5, 435.7]),
  'preparer.officeName': box(1, [131, 324], [686.5, 699.5]),
  'preparer.contactName': box(1, [30, 129.5], [686.5, 699.5]),
  'preparer.name': box(1, [188.5, 324], [710.5, 723]),
  'preparer.profession': box(1, [131, 187.5], [710.5, 723]),
  'preparer.licensedDealerNumber': box(1, [28.4, 131.4], [710.5, 723], 9),
  'preparer.address': box(1, [131, 324], [734, 745]),
  'preparer.phone.prefix': box(1, [30, 55], [734, 745]),
  'preparer.phone.number': box(1, [56, 129.5], [734, 745]),
  'qualifyingCompany.israeliPurchaseAmount': box(1, [132.5, 170], [300.5, 311]),
  'qualifyingCompany.foreignPurchaseAmount': box(1, [56, 98], [300.5, 311]),
  'qualifyingCompany.amortizationAmount': box(1, [64.5, 116], [322, 332.5]),
};

/** The left column of part א, the same in both editions but for its first lines */
const LEFT_ITEMS: Form1214Boxes['ticks'] = {
  'declarations.form6111Obligation': yesNo(81.2, 367.4, 292.2),
  'declarations.hasTaxPlanningAction': yesNo(314.8, 449.1, 348.9),
  'declarations.partOfMultinationalGroup': yesNo(94.9, 227.4, 141.8),
  'declarations.directorsReceivedOpinion': yesNo(114.3, 141.8, 56.9),
  'declarations.tookReportablePosition': yesNo(135.4, 124.4, 54.8),
  'declarations.hadRelatedPartyTransactions': yesNo(76.7, 155.7, 56.4),
  'declarations.controlsBodyOfPersons': yesNo(154, 155.7, 56),
  'declarations.holdsRightsInBodyOfPersons': yesNo(172.6, 155.7, 56),
  'declarations.appliesAccountingStandards': yesNo(190.6, 80.8, 56),
  'declarations.requestsAdvancePayments': yesNo(210.5, 141.9, 56.4),
  'declarations.hasBuildingIncome': yesNo(229.2, 141.9, 56.4),
  'declarations.isTrustBeneficiary': [tick('1', 240.1, 228.4)],
  'qualifyingCompany.purchased': [tick('1', 294.2, 220.4), tick('2', 302.4, 43.6)],
  'qualifyingCompany.amortizationClaimed': yesNo(325.4, 220.4, 43.6),
};

const SIGNATORY: FormBox = box(1, [429, 541.3], [779, 794]);

const RELATED_COMPANY_ROWS: ReadonlyArray<Record<string, FieldBox>> = [498, 515, 532].map(
  bottom => {
    const rows = [bottom - 15.5, bottom] as const;
    return {
      companyName: box(1, [294, 544], rows),
      companyFileNumber: box(1, [191.9, 293.6], rows, 9),
      relationType: box(1, [120, 191.5], rows),
      assessingOfficeCode: box(1, [30, 119.5], rows),
    };
  },
);

const SHAREHOLDER_ROWS: ReadonlyArray<Record<string, FieldBox>> = [587.1, 604.1, 621.1, 637.8].map(
  bottom => {
    const rows = [bottom - 15.5, bottom] as const;
    return {
      // the last cell is narrower than the others, so the cells are drawn a little closer
      idNumber: box(1, [448.2, 546.5], rows, 9),
      fullName: box(1, [350.2, 443], rows),
      isControllingShareholder: box(1, [322, 349.8], rows),
      dividendRightsPercent: box(1, [291.7, 321.7], rows),
      votingRightsPercent: box(1, [261.4, 291.3], rows),
      otherRightsPercent: box(1, [231.1, 261], rows),
      isMaterialShareholder: box(1, [205.4, 230.7], rows),
      salaryMonths1To9: box(1, [146.2, 205], rows),
      salaryMonths10To12: box(1, [87.1, 145.8], rows),
      otherPayments: box(1, [29.3, 86.7], rows),
    };
  },
);

// ---- page 2 ----

type Rows = Readonly<Record<string, number>>;

/** An amount has nine cells, left of its code; `bottoms` are the lines under the rows */
const amounts = (x: readonly [number, number], bottoms: Rows): Record<string, FieldBox> =>
  Object.fromEntries(
    Object.entries(bottoms).map(([code, bottom]) => [code, box(2, x, [bottom - 14.5, bottom], 9)]),
  );
const small = (x: readonly [number, number], cells: number, bottoms: Rows) =>
  Object.fromEntries(
    Object.entries(bottoms).map(([code, bottom]) => [
      code,
      box(2, x, [bottom - 14.5, bottom], cells),
    ]),
  );
const RIGHT = [295.2, 396.9] as const;
const LEFT = [29.2, 130.9] as const;

// ---- page 3, the transmitter's box, the same in both editions ----

const choice = (x: readonly [number, number], bottom: number, cells: number) =>
  box(3, x, [bottom - 14.5, bottom], cells);

const PAGE_3: Form1214Boxes['codes'] = {
  '015': choice([512.1, 534.5], 644.6, 2),
  '115': choice([468.7, 491.9], 644.6, 2),
  '102': choice([349.2, 365.8], 644.8, 1),
  '018': choice([202.6, 220], 637.1, 1),
  '101': choice([516, 531.6], 707.4, 1),
  '263': choice([454, 470], 707.4, 1),
  '273': choice([348.1, 364.2], 707.4, 1),
  '122': choice([192.1, 207.7], 707.4, 1),
  '014': choice([127.2, 149.9], 707.4, 2),
  '008': choice([517.2, 532.8], 759.8, 1),
  // a count up to 12 in a box that is not divided
  '259': box(3, [369.9, 385.5], [745.3, 759.8]),
  '226': choice([296, 311.6], 757.8, 1),
  '108': choice([127, 142.6], 757.8, 1),
  '162': choice([517.2, 532.8], 799.5, 1),
  '045': choice([160, 261.7], 805.8, 9),
  '046': choice([33.7, 135.2], 805.8, 9),
};

const BANK: Form1214Boxes['codes'] = { '277': box(1, [105, 207], [446.5, 458.5], 9) };

/** The code of `bank` and `branch` */
export const BANK_BRANCH_CODE = '278';
const BRANCH_BOX: FieldBox = box(1, [54.8, 88.7], [446.5, 458.5], 3);
const BANK_BOX: FieldBox = box(1, [32.2, 54.8], [446.5, 458.5], 2);

const PAGE_FILE_NUMBERS: readonly FormBox[] = [
  box(2, [97, 218.6], [12, 23.3]),
  box(3, [96, 217.7], [18.8, 30.2]),
];

/** "מס' עמדה", next to code 273: room for one of the reported positions */
const POSITION: Form1214Boxes['fields'] = {
  'declarations.reportablePositions[0]': box(3, [231.4, 265.6], [696.4, 708.6], 3),
};

/** The row for other taxable income and the counts of attached certificates, by their lines */
const pageTwoFields = (lines: {
  source: number;
  amount: number;
  donations: number;
  withholding: number;
}): Form1214Boxes['fields'] => ({
  'otherTaxableIncome.source': box(2, [297, 392], [lines.source - 10.5, lines.source]),
  'otherTaxableIncome.amount': box(2, [331.8, 392], [lines.amount - 10, lines.amount]),
  'otherTaxableIncome.ratePercent': box(2, [294.8, 312.8], [lines.amount - 9, lines.amount + 1.5]),
  'attachments.donationReceiptsCount': box(
    2,
    [192.9, 219.9],
    [lines.donations - 8, lines.donations],
  ),
  'attachments.withholdingCertificatesCount': box(
    2,
    [236.4, 260.2],
    [lines.withholding - 8, lines.withholding],
  ),
});

/** The positions that the editions of 2024 and 2025 share, besides those of single fields */
const COMMON_2024_2025 = {
  bank: BANK_BOX,
  branch: BRANCH_BOX,
  relatedCompanyRows: RELATED_COMPANY_ROWS,
  shareholderRows: SHAREHOLDER_ROWS,
  signatory: SIGNATORY,
  pageFileNumbers: PAGE_FILE_NUMBERS,
} satisfies Partial<Form1214Boxes>;

const BOXES: Readonly<Record<number, Form1214Boxes>> = {
  2024: {
    ...COMMON_2024_2025,
    fields: {
      ...COMPANY_AND_PREPARER,
      ...POSITION,
      ...pageTwoFields({ source: 405.1, amount: 419, donations: 417, withholding: 719.6 }),
    },
    ticks: {
      ...LEFT_ITEMS,
      'declarations.financialStatementsAttached': item(94),
      'declarations.familyCompany.isFamilyCompany': item(106.6),
      'declarations.isHouseCompany': item(121.7),
      'declarations.fewMembersCompany62A': item(132.8),
      'declarations.form1343Attached': item(143),
      'declarations.form1344Attached': item(153.3),
      'declarations.consolidatedReport': [tick('1', 163.6, ITEM_X), tick('2', 173.6, ITEM_X)],
      'declarations.claimsCapitalInvestmentLawBenefits': item(182.9),
      'declarations.dividendDistributed': item(242.4),
      'declarations.specialYear.marked': item(252.5),
      'declarations.foreignInvestors': item(263.9),
      'declarations.partnerInPartnership': item(275),
      'declarations.isKibbutz': item(286.4),
      'declarations.nonDeductibleSalaryExpenses': [tick('1', 259.3, 231)],
    },
    dates: {
      'declarations.beneficiaryEnterprise.noticeDate': slashed(
        [335, 348.7, 363.7, 386],
        [218.5, 229.5],
      ),
      'declarations.specialYear.balanceSheetDate': slashed(
        [321, 336.5, 354.9, 380.3],
        [249.8, 260.8],
      ),
    },
    codes: {
      ...BANK,
      ...PAGE_3,
      ...amounts(RIGHT, {
        '020': 56.6,
        '030': 76.4,
        '031': 96.2,
        '039': 134,
        '040': 153.5,
        '151': 173,
        '152': 192.5,
        '163': 213,
        '043': 232.3,
        '187': 271.5,
        '023': 312.3,
        '061': 331.8,
        '155': 350.9,
        '024': 372,
        '157': 391.9,
        '027': 477,
        '029': 497,
        '032': 532.8,
        '064': 551.5,
        '290': 588.1,
        '127': 624.7,
        '227': 644.5,
        '217': 680.3,
        '218': 699.7,
        '219': 718.7,
        '221': 738.1,
        '121': 756.6,
        '209': 792.7,
        '068': 812.5,
      }),
      ...amounts(LEFT, {
        '271': 54.4,
        '286': 72.9,
        '211': 91.2,
        '086': 109.1,
        '126': 127.4,
        '225': 145.8,
        '160': 164.1,
        '096': 182.7,
        '299': 201.4,
        '164': 219.8,
        '065': 237.5,
        '062': 267.6,
        '080': 286,
        '084': 304,
        '159': 322.4,
        '094': 352.9,
        '088': 371.2,
        '097': 389.3,
        '070': 418.4,
        '185': 436.4,
        '069': 454.7,
        '165': 473.4,
        '105': 491.3,
        '106': 509.5,
        '107': 527.9,
        '072': 546.2,
        '081': 564.5,
        '142': 613,
        '148': 631.3,
        '149': 649.8,
        '143': 667.3,
        '047': 685.7,
        '010': 721.1,
        '012': 739.4,
        '113': 757.7,
        '013': 776,
        '011': 794.1,
        '091': 812.4,
      }),
      ...small([374.3, 396.9], 2, { '033': 115.2, '063': 251.8, '188': 292, '028': 457.8 }),
      ...small([97, 130.9], 3, { '141': 594.8 }),
    },
  },
  2025: {
    ...COMMON_2024_2025,
    fields: {
      ...COMPANY_AND_PREPARER,
      ...POSITION,
      ...pageTwoFields({ source: 395.5, amount: 407.1, donations: 387.1, withholding: 730.9 }),
    },
    ticks: {
      ...LEFT_ITEMS,
      'declarations.financialStatementsAttached': item(93.9),
      'declarations.familyCompany.isFamilyCompany': item(106.1),
      'declarations.isHouseCompany': item(120.5),
      'declarations.fewMembersCompany62A': itemYesNo(131.2, 336.3, 306.5),
      'declarations.undistributedProfitsSection6Applies': itemYesNo(140.4, 306.4, 276.7),
      'declarations.form1343Attached': item(150),
      'declarations.form1344Attached': item(159.9),
      'declarations.consolidatedReport': [tick('1', 169.8, ITEM_X), tick('2', 179.4, ITEM_X)],
      'declarations.claimsCapitalInvestmentLawBenefits': item(188.3),
      'declarations.dividendDistributed': item(245.4),
      'declarations.specialYear.marked': item(255.1),
      'declarations.foreignInvestors': item(266),
      'declarations.partnerInPartnership': item(276.7),
      'declarations.isKibbutz': item(287.7),
      'declarations.nonDeductibleSalaryExpenses': [tick('1', 257.5, 229.2)],
    },
    dates: {
      'declarations.beneficiaryEnterprise.noticeDate': slashed(
        [335, 348.7, 363.7, 386],
        [222.3, 233],
      ),
      'declarations.specialYear.balanceSheetDate': slashed(
        [321, 336.5, 354.9, 380.3],
        [252.4, 263.1],
      ),
    },
    codes: {
      ...BANK,
      ...PAGE_3,
      ...amounts(RIGHT, {
        '020': 54.6,
        '030': 72.9,
        '031': 91.2,
        '039': 126.1,
        '040': 144.1,
        '151': 162.1,
        '152': 180.2,
        '163': 199.1,
        '043': 216.9,
        '187': 253.1,
        '023': 290.8,
        '061': 308.8,
        '155': 326.5,
        '024': 346,
        '157': 364.3,
        '073': 382.5,
        '027': 459.7,
        '029': 478.2,
        '032': 506.6,
        '064': 523.9,
        '290': 553.1,
        '127': 583.2,
        '227': 601.5,
        '217': 629.5,
        '218': 647.4,
        '219': 664.9,
        '221': 682.8,
        '121': 699.9,
        '209': 729.2,
        '068': 747.4,
        '271': 777.2,
        '286': 795.7,
        '211': 814,
      }),
      ...amounts(LEFT, {
        '086': 52.2,
        '126': 68.8,
        '225': 85.6,
        '160': 102.2,
        '096': 119.2,
        '299': 136.2,
        '164': 153,
        '065': 169.1,
        '062': 197.1,
        '080': 213.9,
        '084': 230.3,
        '159': 247.1,
        '166': 263.8,
        '094': 294.1,
        '088': 310.8,
        '097': 327.2,
        '167': 343.8,
        '169': 360.2,
        '070': 388.3,
        '185': 404.8,
        '069': 421.4,
        '165': 438.5,
        '105': 454.7,
        '106': 471.4,
        '107': 488.1,
        '072': 504.8,
        '081': 521.5,
        '142': 563.9,
        '148': 580.5,
        '149': 597.3,
        '170': 613.3,
        '171': 630,
        '173': 645.9,
        '175': 664.8,
        '143': 681.2,
        '047': 697.9,
        '010': 732.2,
        '012': 748.9,
        '113': 765.5,
        '013': 782.2,
        '011': 798.7,
        '091': 815.3,
      }),
      ...small([374.3, 396.9], 2, { '033': 108.7, '063': 234.9, '188': 272, '028': 442 }),
      ...small([97, 130.9], 3, { '141': 547.2 }),
    },
  },
};

export function form1214Boxes(year: number): Form1214Boxes | undefined {
  return BOXES[year];
}
