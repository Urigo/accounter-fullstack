import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import {
  SecuritiesCapitalLossOffsetRule,
  SecuritiesIncomeKind,
  SecuritiesIncomeLocality,
  SecuritiesSemiAnnualIncomeFragmentDoc,
  type SecuritiesSemiAnnualIncomeFragment,
} from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { ROUTES } from '../../../../router/routes.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Amount, BilingualLabel, SectionHeading } from './declaration-line.js';
import {
  formatShekels,
  formatShortDate,
  INCOME_KIND_LABELS,
  INCOME_LOCALITY_LABELS,
  type LossOffsetItemIds,
} from './helpers.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment SecuritiesSemiAnnualIncome on SecuritiesSemiAnnualReport {
    id
    capitalLossOffsetRule
    incomeItems {
      id
      kind
      locality
      chargeId
      executionId
      date
      security
      description
      gross {
        raw
      }
      foreignTaxWithheld {
        raw
      }
      israeliTaxWithheld {
        raw
      }
      capitalLossOffsetEligible
      capitalLossOffset {
        raw
      }
    }
    firstHalfCapitalLossOffsetAgainstOwnIncome {
      raw
    }
    firstHalfIncomeItems {
      id
      kind
      locality
      chargeId
      executionId
      date
      security
      description
      gross {
        raw
      }
      foreignTaxWithheld {
        raw
      }
      israeliTaxWithheld {
        raw
      }
      capitalLossOffsetEligible
      capitalLossOffset {
        raw
      }
    }
  }
`;

const COLUMNS: { he: string; en: string; numeric?: boolean }[] = [
  { he: 'תאריך', en: 'Date' },
  { he: 'נייר ערך', en: 'Security' },
  { he: 'מקומי / זר', en: 'Locality' },
  { he: 'ברוטו', en: 'Gross', numeric: true },
  { he: 'מס זר', en: 'Foreign tax', numeric: true },
  { he: 'מס שנוכה בישראל', en: 'Israeli tax', numeric: true },
  { he: 'קיזוז הפסד הון', en: 'Capital loss offset', numeric: true },
];

const RULE_NOTES: Record<SecuritiesCapitalLossOffsetRule, string> = {
  [SecuritiesCapitalLossOffsetRule.AllTaxableIncome]:
    'הפסד ההון של השנה קוזז מכל ההכנסות החייבות, תחילה מאלה שנוכה מהן הכי מעט מס זר.',
  [SecuritiesCapitalLossOffsetRule.NoForeignTaxWithheld]:
    'הפסד ההון של השנה קוזז רק מהכנסות שלא נוכה מהן מס זר.',
  [SecuritiesCapitalLossOffsetRule.SelectedItems]: 'הפסד ההון של השנה קוזז רק מההכנסות שנבחרו.',
};

/** Local dividends are exempt for a company, so no loss offsets them */
const isExempt = (item: { kind: SecuritiesIncomeKind; locality: SecuritiesIncomeLocality }) =>
  item.kind === SecuritiesIncomeKind.Dividend && item.locality === SecuritiesIncomeLocality.Local;

type IncomeItem = SecuritiesSemiAnnualIncomeFragment['incomeItems'][number];

type ToggleLossOffset = (item: LossOffsetItemIds, selected: boolean) => void;

type Props = {
  data: FragmentType<typeof SecuritiesSemiAnnualIncomeFragmentDoc>;
  /** When the accountant chooses the income the capital loss offsets: a record was (un)selected */
  onToggleLossOffset?: ToggleLossOffset;
};

/** A half's income records, a table per kind */
function IncomeTables({
  items: allItems,
  onToggleLossOffset,
}: {
  items: readonly IncomeItem[];
  onToggleLossOffset?: ToggleLossOffset;
}): ReactElement {
  return (
    <>
      {[SecuritiesIncomeKind.Dividend, SecuritiesIncomeKind.Interest].map(kind => {
        const items = allItems.filter(item => item.kind === kind);
        return (
          <div key={kind} className="mb-6">
            <h4 className="mb-1 mt-4 text-sm font-semibold">
              <BilingualLabel he={INCOME_KIND_LABELS[kind].he} en={INCOME_KIND_LABELS[kind].en} />
            </h4>
            {items.length === 0 ? (
              <p className="py-2 text-xs text-gray-500">אין · None</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="table-header-group">
                  <tr className="border-b border-gray-300 text-gray-600">
                    {onToggleLossOffset && (
                      <th className="px-1 py-2 align-bottom font-medium print:hidden">
                        <span className="sr-only">Offset the capital loss</span>
                      </th>
                    )}
                    {COLUMNS.map(column => (
                      <th
                        key={column.en}
                        className={`px-1 py-2 align-bottom font-medium ${column.numeric ? 'text-end' : 'text-start'}`}
                      >
                        <BilingualLabel
                          he={column.he}
                          en={column.en}
                          align={column.numeric ? 'end' : 'start'}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => (
                    <tr
                      key={item.id}
                      className="break-inside-avoid border-b border-gray-100 align-top"
                    >
                      {onToggleLossOffset && (
                        <td className="px-1 py-1.5 print:hidden">
                          <Checkbox
                            aria-label="Offset the capital loss against this income"
                            checked={item.capitalLossOffsetEligible}
                            disabled={isExempt(item)}
                            onCheckedChange={checked => onToggleLossOffset(item, checked === true)}
                          />
                        </td>
                      )}
                      <td className="px-1 py-1.5">
                        <Link
                          to={ROUTES.CHARGES.DETAIL(item.chargeId)}
                          className="hover:underline print:no-underline"
                        >
                          <Amount>{formatShortDate(item.date)}</Amount>
                        </Link>
                      </td>
                      <td className="px-1 py-1.5">
                        <div dir="ltr" className="text-right">
                          {item.security ?? item.description ?? '—'}
                        </div>
                      </td>
                      <td className="px-1 py-1.5">{INCOME_LOCALITY_LABELS[item.locality].he}</td>
                      <td className="px-1 py-1.5 text-end font-medium">
                        <Amount>{formatShekels(item.gross.raw)}</Amount>
                      </td>
                      <td className="px-1 py-1.5 text-end">
                        <Amount>{formatShekels(item.foreignTaxWithheld.raw)}</Amount>
                      </td>
                      <td className="px-1 py-1.5 text-end">
                        <Amount>{formatShekels(item.israeliTaxWithheld.raw)}</Amount>
                      </td>
                      <td className="px-1 py-1.5 text-end">
                        {item.capitalLossOffsetEligible ? (
                          <Amount>{formatShekels(item.capitalLossOffset.raw)}</Amount>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * Appendix B: the half's dividend and interest ledger records, by kind, with the capital loss each
 * one took
 */
export function IncomeAppendix({ data, onToggleLossOffset }: Props): ReactElement {
  const {
    incomeItems,
    capitalLossOffsetRule,
    firstHalfIncomeItems,
    firstHalfCapitalLossOffsetAgainstOwnIncome,
  } = getFragmentData(SecuritiesSemiAnnualIncomeFragmentDoc, data);

  return (
    <section
      dir="rtl"
      lang="he"
      className="mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white p-10 text-gray-900 shadow-sm print:max-w-none print:break-before-page print:rounded-none print:border-0 print:p-0 print:shadow-none"
    >
      <SectionHeading
        he="נספח ב׳ – פירוט הכנסות מדיבידנד ומריבית"
        en="Appendix B – dividend and interest income"
      />
      <IncomeTables items={incomeItems} onToggleLossOffset={onToggleLossOffset} />
      <p className="text-xs text-gray-500">
        לפי רישומי הספרים בקטגוריות המס של הכנסות מניירות ערך, לפי תאריך הרישום. סכום שלילי הוא
        ביטול. {RULE_NOTES[capitalLossOffsetRule]}
      </p>
      {firstHalfIncomeItems && (
        // for the accountant, not the filing: the year's selection re-settles the first half
        <div className="mt-8 rounded-lg border border-amber-300 bg-amber-50 p-4 print:hidden">
          <h4 className="text-sm font-semibold">
            <BilingualLabel
              he="הכנסות המחצית הראשונה – לבדיקת ההפסד המועבר"
              en="First half's income – to check the loss carried into this half"
            />
          </h4>
          <p dir="ltr" className="my-2 text-left text-xs text-gray-700">
            The capital loss offset selection is the year&apos;s, so it also decides what the first
            half&apos;s loss offset there and carried into this half. Under the selection now set it
            offset{' '}
            <strong>{formatShekels(firstHalfCapitalLossOffsetAgainstOwnIncome?.raw ?? 0)}</strong>{' '}
            of the first half&apos;s income. Check that this matches the first half&apos;s report as
            filed; select its income here if it does not.
          </p>
          <IncomeTables items={firstHalfIncomeItems} onToggleLossOffset={onToggleLossOffset} />
        </div>
      )}
    </section>
  );
}
