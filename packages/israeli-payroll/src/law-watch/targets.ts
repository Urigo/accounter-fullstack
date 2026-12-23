import { getYearRules, SUPPORTED_YEARS } from '../rules/index.js';
import { SOURCES, type SourceKey } from '../rules/sources.js';
import type { YearRules } from '../rules/types.js';

/** A value from the package's rules that a source page should show. */
export interface ExpectedValue {
  label: string;
  value: number;
}

export interface WatchTarget {
  id: string;
  title: string;
  url: string;
  /**
   * - `page`: fetch; look for the expected values and the new-publication markers; hash if asked.
   * - `appears`: a document that should NOT exist yet (next year's circular or booklet); finding it
   *   is the change.
   */
  kind: 'page' | 'appears';
  expect?: ExpectedValue[];
  /** Text that, when present, means something new was published (e.g. "לשנת 2027"). */
  newPublicationMarkers?: string[];
  /** Hash the content and compare it with the stored snapshot (for documents that rarely change). */
  hash?: boolean;
  /** Restrict the text to the part between these markers (first occurrence). */
  section?: { start: string; end?: string };
  /** The rules source this target re-reads. */
  source?: SourceKey;
}

const pct = (n: number) => Math.round(n * 100) / 100;
const btlFile = (file: string) =>
  `https://www.btl.gov.il/Insurance/HozrimBituah/Hozrim/${encodeURIComponent(file)}`;
const itaBooklet = (year: number) =>
  `https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-${year}.pdf`;

/**
 * The sources the weekly law watch re-reads, with the values of the latest rules year each should
 * show. A page that stops showing a value, or a document for the next year that appears, is reported.
 */
export function defaultWatchTargets(
  year = Math.max(...SUPPORTED_YEARS),
  rules: YearRules = getYearRules(year),
): WatchTarget[] {
  const next = year + 1;
  const bl = rules.bituachLeumi.at(-1)!;
  const regular = bl.rates.regular;
  const brackets = rules.incomeTax.monthlyBrackets
    .filter(b => b.upTo !== null)
    .map(b => b.upTo!) as number[];
  const minimumWage = rules.minimumWage.at(-1)!;
  const pt = rules.pensionTax;
  const nextYearMarkers = [`לשנת ${next}`, `לשנת המס ${next}`, `בשנת ${next}`];
  const page = (id: string, source: SourceKey, extra: Partial<WatchTarget>): WatchTarget => ({
    id,
    title: SOURCES[source].title,
    url: SOURCES[source].url,
    kind: 'page',
    source,
    ...extra,
  });
  return [
    page('btl-circulars-index', 'btl_circulars_index', { newPublicationMarkers: nextYearMarkers }),
    page('btl-rates-page', 'btl_rates_page', {
      expect: [
        { label: 'reduced band', value: bl.reducedThreshold },
        { label: 'maximum insurable income', value: bl.maxInsurable },
        {
          label: 'employee reduced rate',
          value: pct(regular.employee.reducedNi + regular.employee.reducedHealth),
        },
        {
          label: 'employee full rate',
          value: pct(regular.employee.fullNi + regular.employee.fullHealth),
        },
        { label: 'employer reduced rate', value: regular.employer.reduced },
        { label: 'employer full rate', value: regular.employer.full },
      ],
    }),
    page('btl-minimum-wage', 'btl_minimum_wage_page', {
      expect: [
        { label: 'monthly minimum wage', value: minimumWage.monthly },
        { label: 'hourly minimum wage', value: minimumWage.hourly },
      ],
    }),
    page('btl-average-wage', 'btl_average_wage_page', {
      expect: [
        { label: 'average wage (contributions)', value: rules.averageWage.btlContributions },
      ],
    }),
    page('btl-circular-current', bl.sources[0]!, { hash: true }),
    {
      id: 'btl-circular-next-year',
      title: `BTL employer circular for ${next}`,
      url: btlFile(`שינוי בתשלום דמי ביטוח לאומי ודמי ביטוח בריאות לשנת ${next}.pdf`),
      kind: 'appears',
    },
    {
      id: 'ita-booklet-next-year',
      title: `Tax Authority monthly deductions booklet for ${next}`,
      url: itaBooklet(next),
      kind: 'appears',
    },
    page('kz-tax-brackets', 'kz_tax_brackets', {
      expect: brackets.map((b, i) => ({ label: `bracket ${i + 1} top (monthly)`, value: b })),
      newPublicationMarkers: nextYearMarkers,
    }),
    page('kz-credit-points', 'kz_credit_points', {
      expect: [
        { label: 'credit point value per month', value: rules.creditPoints.pointValueMonthly },
      ],
      newPublicationMarkers: nextYearMarkers,
    }),
    page('kz-minimum-wage', 'kz_minimum_wage', {
      expect: [{ label: 'monthly minimum wage', value: minimumWage.monthly }],
    }),
    page('kz-convalescence', 'kz_havraa', {
      expect: [
        { label: 'convalescence daily rate', value: rules.convalescenceDailyRate.at(-1)!.amount },
      ],
      newPublicationMarkers: nextYearMarkers,
    }),
    page('kz-45a', 'kz_45a', {
      expect: [
        // the deposit that earns the credit: 7% of the insured-income cap, a month and a year
        {
          label: '45א maximum credited deposit (monthly)',
          value: Math.round((pt.insuredIncomeCapMonthly * pt.creditMaxDepositPct) / 100),
        },
        {
          label: '45א maximum credited deposit (annual)',
          value: Math.round((12 * pt.insuredIncomeCapMonthly * pt.creditMaxDepositPct) / 100),
        },
      ],
    }),
    page('kz-employer-pension-exemption', 'kz_employer_pension_exemption', {
      expect: [
        // 7.5% of the 3(ה3) salary cap
        {
          label: '3(ה3) exempt employer deposit (monthly)',
          value: Math.round((pt.employerSalaryCapMonthly * pt.employerExemptPct) / 100),
        },
      ],
    }),
  ];
}
