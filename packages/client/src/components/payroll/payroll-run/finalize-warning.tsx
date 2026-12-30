import type { ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { behindPreview, formatMonth, type PayrollMonth } from '../../../helpers/payroll.js';
import { t } from '../../../i18n/index.js';
import type { FinalizeWarningQuery } from '../../../relay/__generated__/FinalizeWarningQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { ROUTES } from '../../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { earlierMonthsTitle } from './earlier-months-alert.js';

const warningQuery = graphql`
  query FinalizeWarningQuery($month: String!) {
    payrollRun(month: $month) {
      totals {
        gross
      }
      payslips {
        workerId
        ytd {
          months
        }
      }
    }
    payrollPreview(month: $month) {
      totals {
        gross
      }
      payslips {
        workerId
        ytd {
          months
        }
      }
      ...EarlierMonthsAlert_preview @relay(mask: false)
    }
  }
`;

type Props = {
  /** a month with an approved run */
  month: PayrollMonth;
};

/**
 * What the payroll page of the month warns of before its run is finalized, in short, for an owner
 * who finalizes without opening that page: the run is out of date, or its year-to-date amounts
 * leave out an earlier month. Like the page, it only tells, and holds nothing back.
 */
export function FinalizeWarning({ month }: Props): ReactElement {
  const { data, fetching, error } = useFormQuery<FinalizeWarningQuery>(
    warningQuery,
    { month },
    { quiet: true },
  );
  if (fetching) {
    return <p className="text-sm text-gray-500">{t('Checking whether the run is up to date…')}</p>;
  }

  const { grossDiffers, leavesOutStoredMonth } = behindPreview(
    data?.payrollRun,
    data?.payrollPreview,
  );
  const outOfDate = grossDiffers || leavesOutStoredMonth;
  const earlierMonths = data ? earlierMonthsTitle(data.payrollPreview) : null;

  return (
    <>
      <PayrollErrorAlert error={error} subject={t('the payroll preview')} />
      {(outOfDate || earlierMonths) && (
        <Alert className="border-amber-300 bg-amber-50" data-testid="finalize-warning">
          <AlertTriangle className="size-4" />
          {outOfDate && (
            <>
              <AlertTitle>{t('The run is out of date')}</AlertTitle>
              <AlertDescription className="mb-3">
                {t(
                  'Calculated now, the run’s amounts are different. Recalculate it before finalizing.',
                )}
              </AlertDescription>
            </>
          )}
          {earlierMonths && (
            <>
              <AlertTitle>{earlierMonths}</AlertTitle>
              <AlertDescription className="mb-3">
                {t(
                  'Income tax is calculated from these amounts, and finalizing keeps them for good.',
                )}
              </AlertDescription>
            </>
          )}
          <AlertDescription>
            <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.MONTH(month)}>
              {t('Details on the payroll page of {month}', { month: formatMonth(month) })}
            </Link>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
