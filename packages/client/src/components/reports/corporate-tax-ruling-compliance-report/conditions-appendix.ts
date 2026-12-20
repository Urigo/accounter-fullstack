/** What the appendix reads of a checked condition. */
export type AppendixCondition = {
  rule: string;
  numerator: { raw: number };
  denominator: { raw: number };
  ratio?: { formatted: string } | null;
  isCompliant?: boolean | null;
  excludedAreaAAmount: { raw: number };
  base: readonly {
    counterpartyName?: string | null;
    amount: { raw: number };
    city?: string | null;
    country?: string | null;
    developmentArea?: string | null;
    developmentAreaNote?: string | null;
    inBase: boolean;
  }[];
};

const AREA_LABELS: Record<string, string> = {
  AREA_A: 'Development area A',
  OUTSIDE_AREA_A: 'Israel, outside area A',
  ABROAD: 'Abroad',
  UNKNOWN: 'Unknown',
};

export function developmentAreaText(area: string | null | undefined): string {
  return area ? (AREA_LABELS[area] ?? area) : '';
}

export function complianceText(isCompliant: boolean | null | undefined): string {
  if (isCompliant == null) {
    return 'Undefined (no base)';
  }
  return isCompliant ? 'Met' : 'Not met';
}

function cell(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const amount = (value: number) => value.toFixed(2);

/**
 * The ruling-conditions appendix of a year as CSV: for each condition, a summary line (the
 * condition, numerator, denominator, ratio, result) followed by the counterparties of its base.
 */
export function conditionsAppendixCsv(
  year: number,
  conditions: readonly AppendixCondition[],
): string {
  const rows: (string | number)[][] = [
    [
      'Year',
      'Condition',
      'Line',
      'Counterparty',
      'City',
      'Country',
      'Area',
      'Area note',
      'Counted',
      'Amount',
      'Denominator',
      'Ratio',
      'Result',
    ],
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
      condition.excludedAreaAAmount.raw
        ? `Development area A left out: ${amount(condition.excludedAreaAAmount.raw)}`
        : '',
      '',
      amount(condition.numerator.raw),
      amount(condition.denominator.raw),
      condition.ratio?.formatted ?? '',
      complianceText(condition.isCompliant),
    ]);
    for (const line of condition.base) {
      rows.push([
        year,
        condition.rule,
        'Counterparty',
        line.counterpartyName ?? '(none)',
        line.city ?? '',
        line.country ?? '',
        developmentAreaText(line.developmentArea),
        line.developmentAreaNote ?? '',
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
