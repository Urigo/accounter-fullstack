import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import {
  SecuritiesCapitalLossOffsetRule,
  SecuritiesIncomeKind,
  SecuritiesIncomeLocality,
} from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';
import type {
  IncomeAppendix_report$data,
  IncomeAppendix_report$key,
} from '../../../../relay/__generated__/IncomeAppendix_report.graphql.js';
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

const reportFragment = graphql`
  fragment IncomeAppendix_report on SecuritiesSemiAnnualReport {
    id
    capitalLossOffsetRule
    capitalLossOffsetUnmatchedItemIds
    incomeItems {
      id
      ledgerRecordId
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
      ledgerRecordId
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
  [SecuritiesCapitalLossOffsetRule.NotCoveredByForeignTaxCredit]:
    'כמו בחישוב השנתי, הפסד ההון של השנה לא קוזז מהכנסה שהמס עליה מכוסה בזיכוי ממס זר (המס הזר שניתן לזכות ÷ שיעור המס), ומה שלא קוזז מועבר הלאה.',
  [SecuritiesCapitalLossOffsetRule.AllTaxableIncome]:
    'החישוב הקודם, לשחזור דוחות שכבר הוגשו: הפסד ההון של השנה קוזז מכל ההכנסות החייבות, תחילה מאלה שנוכה מהן הכי מעט מס זר.',
  [SecuritiesCapitalLossOffsetRule.SelectedItems]: 'הפסד ההון של השנה קוזז רק מההכנסות שנבחרו.',
};

/** Local dividends are exempt for a company, so no loss offsets them */
const isExempt = (item: { kind: SecuritiesIncomeKind; locality: SecuritiesIncomeLocality }) =>
  item.kind === SecuritiesIncomeKind.Dividend && item.locality === SecuritiesIncomeLocality.Local;

type IncomeItem = IncomeAppendix_report$data['incomeItems'][number];

type ToggleLossOffset = (item: LossOffsetItemIds, selected: boolean) => void;

type Props = {
  data: IncomeAppendix_report$key;
  /**
   * When the accountant chooses the income the capital loss offsets: a record was (un)selected.
   * `unmatchedIds` are the selected ids the server found no record of the year for.
   */
  onToggleLossOffset?: (
    item: LossOffsetItemIds,
    selected: boolean,
    unmatchedIds: readonly string[],
  ) => void;
};

/**
 * Appendix B: the half's dividend and interest ledger records, by kind, with the capital loss each
 * one took
 */
export function IncomeAppendix({ data, onToggleLossOffset }: Props): ReactElement {
  const {
    incomeItems,
    capitalLossOffsetRule,
    capitalLossOffsetUnmatchedItemIds,
    firstHalfIncomeItems,
    firstHalfCapitalLossOffsetAgainstOwnIncome,
  } = useFragment(reportFragment, data);
  const toggle: ToggleLossOffset | undefined = onToggleLossOffset
    ? (item, selected) => onToggleLossOffset(item, selected, capitalLossOffsetUnmatchedItemIds)
    : undefined;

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
      <IncomeTables items={incomeItems} onToggleLossOffset={toggle} />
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
          <p className="my-2 text-xs text-gray-700">
            {t(
              "The capital loss offset selection is the year's, so it also decides what the first half's loss offset there and carried into this half.",
            )}{' '}
            {t(
              "Under the selection now set, the first half's loss offset {amount} of the first half's income. Check that this matches the first half's report as filed, or select its income here.",
              { amount: formatShekels(firstHalfCapitalLossOffsetAgainstOwnIncome?.raw ?? 0) },
            )}
          </p>
          <IncomeTables items={firstHalfIncomeItems} onToggleLossOffset={toggle} />
        </div>
      )}
    </section>
  );
}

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
                        <span className="sr-only">{t('Offset the capital loss')}</span>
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
                            aria-label={t('Offset the capital loss against this income')}
                            checked={item.capitalLossOffsetEligible}
                            disabled={isExempt(item)}
                            onCheckedChange={checked =>
                              onToggleLossOffset(
                                {
                                  id: item.ledgerRecordId,
                                  chargeId: item.chargeId,
                                  executionId: item.executionId,
                                },
                                checked === true,
                              )
                            }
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
