/** What the appendix reads of a checked condition. */
export type AppendixCondition = {
  rule: string;
  numerator: { raw: number };
  denominator: { raw: number };
  ratio?: { formatted: string } | null;
  isCompliant?: boolean | null;
  undecidedReason?: string | null;
  excludedAreaAAmount: { raw: number };
  base: readonly {
    counterpartyName?: string | null;
    amount: { raw: number };
    city?: string | null;
    country?: string | null;
    developmentArea?: string | null;
    developmentAreaSource?: string | null;
    developmentAreaNote?: string | null;
    developmentAreaSetBy?: string | null;
    developmentAreaSetAt?: unknown;
    misclassification?: string | null;
    inBase: boolean;
  }[];
};

const AREA_LABELS: Record<string, string> = {
  AREA_A: 'Development area A',
  OUTSIDE_AREA_A: 'Israel, outside area A',
  ABROAD: 'Abroad',
  UNKNOWN: 'Unknown',
};

const AREA_SOURCE_LABELS: Record<string, string> = {
  OVERRIDE: 'Set by hand',
  CITY: 'City match',
  COUNTRY: 'Country',
  NONE: 'Not found',
};

const MISCLASSIFICATION_LABELS: Record<string, string> = {
  MOVE_TO_FOREIGN: 'Move to the foreign development category',
  MOVE_TO_LOCAL: 'Move to the local development category',
};

export function developmentAreaText(area: string | null | undefined): string {
  return area ? (AREA_LABELS[area] ?? area) : '';
}

export function complianceText(isCompliant: boolean | null | undefined): string {
  if (isCompliant == null) {
    return 'Undecided';
  }
  return isCompliant ? 'Met' : 'Not met';
}

function cell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const amount = (value: number) => value.toFixed(2);

const dateText = (value: unknown) => (value ? String(value).slice(0, 10) : '');

const HEADER = [
  'Year',
  'Condition',
  'Line',
  'Counterparty',
  'City',
  'Country',
  'Area',
  'Area found by',
  'Area note',
  'Area set by',
  'Area set on',
  'Category check',
  'Counted',
  'Amount',
  'Denominator',
  'Ratio',
  'Result',
];

/**
 * The ruling-conditions appendix of a year as CSV: a first line naming the development area A list
 * the areas come from, then for each condition a summary line (numerator, denominator, ratio,
 * result) followed by the counterparties of its base, each with how its area was found.
 */
export function conditionsAppendixCsv(
  year: number,
  conditions: readonly AppendixCondition[],
  developmentAreaList?: string | null,
): string {
  const rows: (string | number)[][] = [
    [
      'Development area A list',
      developmentAreaList ?? `None loaded for ${year}: areas are unknown unless set by hand`,
    ],
    HEADER,
  ];
  for (const condition of conditions) {
    rows.push([
      year,
      condition.rule,
      'Total',
      '',
      '',
      '',
      '',
      '',
      condition.excludedAreaAAmount.raw
        ? `Development area A left out: ${amount(condition.excludedAreaAAmount.raw)}`
        : '',
      '',
      '',
      condition.undecidedReason ?? '',
      '',
      amount(condition.numerator.raw),
      amount(condition.denominator.raw),
      condition.ratio?.formatted ?? '',
      complianceText(condition.isCompliant),
    ]);
    for (const line of condition.base) {
      const setByHand = line.developmentAreaSource === 'OVERRIDE';
      rows.push([
        year,
        condition.rule,
        'Counterparty',
        line.counterpartyName ?? '(none)',
        line.city ?? '',
        line.country ?? '',
        developmentAreaText(line.developmentArea),
        line.developmentAreaSource ? (AREA_SOURCE_LABELS[line.developmentAreaSource] ?? '') : '',
        line.developmentAreaNote ?? '',
        setByHand ? (line.developmentAreaSetBy ?? '') : '',
        setByHand ? dateText(line.developmentAreaSetAt) : '',
        line.misclassification ? (MISCLASSIFICATION_LABELS[line.misclassification] ?? '') : '',
        line.inBase ? 'Yes' : 'No',
        amount(line.amount.raw),
        '',
        '',
        '',
      ]);
    }
  }
  return rows.map(row => row.map(cell).join(',')).join('\n');
}
