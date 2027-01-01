import type { ReactElement } from 'react';
import { BusinessTripReportSummaryFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { BusinessTripKind } from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Card } from '../../../ui/card.js';
import { SummaryTable } from './summary-table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportSummaryFields on BusinessTrip {
    id
    kind
    ... on BusinessTrip @defer {
      summary {
        rows {
          type
          quantity
          totalForeignCurrency {
            raw
            currency
          }
          totalLocalCurrency {
            raw
            currency
          }
          taxableForeignCurrency {
            raw
            currency
          }
          taxableLocalCurrency {
            raw
            currency
          }
          maxTaxableForeignCurrency {
            raw
            currency
          }
          excessExpenditure {
            raw
            currency
          }
        }
        errors
      }
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportSummaryFieldsFragmentDoc>;
}

export const Summary = ({ data }: Props): ReactElement => {
  const { summary, kind } = getFragmentData(BusinessTripReportSummaryFieldsFragmentDoc, data);

  if (!summary) {
    return <div>{t('Loading...')}</div>;
  }

  return (
    <div className="flex flex-col gap-2 mt-5">
      <SummaryErrors errors={summary.errors} />
      {kind === BusinessTripKind.Welfare && (
        <p className="text-hc-fg-2">
          {t('An event for the employees, not a business trip: no ceilings apply to it.')}
        </p>
      )}
      <SummaryTable rows={summary.rows} capped={kind !== BusinessTripKind.Welfare} />
    </div>
  );
};

/** What is still missing before the figures of a summary can be relied on */
export function SummaryErrors({
  errors,
}: {
  errors: readonly string[] | null | undefined;
}): ReactElement | null {
  if (!errors?.length) {
    return null;
  }
  return (
    <Card className="p-4 shadow-xs">
      <div className="text-red-500">{t('Errors:')}</div>
      <ul className="list-disc list-inside ps-8 text-sm">
        {errors.map((error, i) => (
          <li key={i} className="text-red-500">
            {serverText(error)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
