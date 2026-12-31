import type { ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Card } from '@/components/ui/card.js';
import type { Currency } from '../../../gql/graphql.js';
import { formatTimelessDate } from '../../../helpers/dates.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import type {
  ReportSummary_report$data,
  ReportSummary_report$key,
} from '../../../relay/__generated__/ReportSummary_report.graphql.js';
import { ROUTES } from '../../../router/routes.js';

const reportSummaryFragment = graphql`
  fragment ReportSummary_report on VatReportResult {
    summary {
      taxableSalesAmount {
        raw
        currency
      }
      taxableSalesVat {
        raw
        currency
      }
      salesRecordCount
      zeroValOrExemptSalesAmount {
        raw
        currency
      }
      otherInputsVat {
        raw
        currency
      }
      equipmentInputsVat {
        raw
        currency
      }
      inputsCount
      totalVat {
        raw
        currency
      }
    }
    incompleteDocuments {
      id
      reasons
      blocksFiling
      document {
        id
        ... on FinancialDocument {
          serialNumber
          date
        }
      }
      charge {
        id
        userDescription
      }
    }
  }
`;

type IncompleteDocument = ReportSummary_report$data['incompleteDocuments'][number];

/** What to fix on a document the report left out, by the server's reason. */
const reasonText = (reason: IncompleteDocument['reasons'][number]): string => {
  switch (reason) {
    case 'NO_AMOUNT':
      return t('no total amount');
    case 'NO_CURRENCY':
      return t('no currency');
    case 'NO_DATE':
      return t('no document date');
    case 'NO_VAT_RATE':
      return t('no VAT rate is stored for its date');
    case 'PROPERTY_WITHOUT_DEPRECIATION':
      return t('its charge is marked as property but has no depreciation records');
    case 'NO_EXCHANGE_RATE':
      return t('no exchange rate is stored for its date');
    case 'NO_COUNTERPARTY':
      return t('its other side is not a business');
    case 'CHARGE_NOT_FOUND':
      return t('its charge does not belong to this business');
    case 'NO_VAT_AMOUNT':
      return t('it is a sale with no VAT amount filled in (enter 0 when there is no VAT)');
    case 'NON_POSITIVE_AMOUNT':
      return t('it is a sale whose total is not above zero');
    default:
      // A reason added on the server after this build.
      return t('it cannot be computed');
  }
};

/** How a person recognises the document: its number and date, else the charge it is on. */
const documentName = ({ document, charge }: IncompleteDocument): string => {
  const serial = document?.serialNumber?.trim();
  const date = document?.date ? formatTimelessDate(document.date) : null;
  if (serial && date) {
    return t('Document {serial} of {date}', { serial, date });
  }
  if (serial) {
    return t('Document {serial}', { serial });
  }
  if (date) {
    return t('A document of {date}', { date });
  }
  const description = charge?.userDescription?.trim();
  return description
    ? t('A document of the charge "{description}"', { description })
    : t('A document with no number or date');
};

type Props = {
  data: ReportSummary_report$key;
};

type Amount = { raw: number; currency: string };

const formatAmount = ({ raw, currency }: Amount): string =>
  formatAmountWithCurrency(raw, currency as Currency);

/** Positive total VAT is payable, negative is refundable, and a zero balance is neither. */
const getTotalVatHint = (totalVat: number): string | undefined => {
  if (totalVat > 0) {
    return t('to pay');
  }
  if (totalVat < 0) {
    return t('to receive');
  }
  return undefined;
};

function IncompleteDocumentsList({
  documents,
}: {
  documents: readonly IncompleteDocument[];
}): ReactElement {
  return (
    <ul className="list-disc space-y-1 ps-5">
      {documents.map(incomplete => (
        <li key={incomplete.id}>
          <bdi>{documentName(incomplete)}</bdi>
          {': '}
          {incomplete.reasons.map(reasonText).join(', ')}
          {incomplete.charge && (
            <>
              {' · '}
              <a
                className="font-medium underline"
                href={ROUTES.CHARGES.DETAIL(incomplete.charge.id)}
              >
                {t('Open the charge')}
              </a>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The month's totals as filed in the PCN874 header. Computed by the server from the same records and
 * the same definitions as the PCN874 file, so the card shows what is filed rather than its own
 * reduction over the report rows. It covers the whole month, whatever the charge-type filter.
 */
export const ReportSummary = ({ data }: Props): ReactElement => {
  const { summary, incompleteDocuments } = useFragment(reportSummaryFragment, data);
  // Absent in a response cached before the field existed.
  const listed = incompleteDocuments ?? [];
  // A document with no date at all is in no month: it is listed, and holds nothing back.
  const leftOut = listed.filter(incomplete => incomplete.blocksFiling !== false);
  const undated = listed.filter(incomplete => incomplete.blocksFiling === false);

  const figures: Array<{ label: string; value: string; hint?: string }> = [
    { label: t('Taxable Sales Amount'), value: formatAmount(summary.taxableSalesAmount) },
    { label: t('Taxable Sales VAT'), value: formatAmount(summary.taxableSalesVat) },
    { label: t('Zero / Exempt Sales'), value: formatAmount(summary.zeroValOrExemptSalesAmount) },
    { label: t('Sales Records'), value: summary.salesRecordCount.toString() },
    { label: t('Other Inputs VAT'), value: formatAmount(summary.otherInputsVat) },
    { label: t('Equipment Inputs VAT'), value: formatAmount(summary.equipmentInputsVat) },
    { label: t('Input Records'), value: summary.inputsCount.toString() },
    {
      label: t('Total VAT'),
      value: formatAmount(summary.totalVat),
      hint: getTotalVatHint(summary.totalVat.raw),
    },
  ];

  return (
    <Card className="p-6">
      <div className="mb-4">
        <h2 className="text-lg font-semibold">{t('Report Summary')}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'As filed in the PCN874 header, for the whole month (not affected by the charge type filter)',
          )}
        </p>
      </div>
      {leftOut.length > 0 && (
        <div
          role="alert"
          className="mb-4 space-y-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm"
        >
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-4 shrink-0 text-destructive" />
            {leftOut.length === 1
              ? t('These totals are partial: 1 document is left out')
              : t('These totals are partial: {count} documents are left out', {
                  count: leftOut.length,
                })}
          </p>
          <p>
            {t(
              'Do not file these totals. Fix what is listed below and reload; the PCN874 file cannot be generated until then.',
            )}
          </p>
          <IncompleteDocumentsList documents={leftOut} />
        </div>
      )}
      {undated.length > 0 && (
        <div
          role="status"
          className="mb-4 space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
        >
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-4 shrink-0 text-amber-600" />
            {undated.length === 1
              ? t("1 document has no date, so it is in no month's report")
              : t("{count} documents have no date, so they are in no month's report", {
                  count: undated.length,
                })}
          </p>
          <p>
            {t(
              'Give each a date and it will be reported in its month. This does not hold back the totals or the PCN874 file of this month.',
            )}
          </p>
          <IncompleteDocumentsList documents={undated} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {figures.map(({ label, value, hint }) => (
          <div key={label} className="space-y-1">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-bold">
              <bdi dir="ltr">{value}</bdi>
            </p>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
        ))}
      </div>
    </Card>
  );
};
