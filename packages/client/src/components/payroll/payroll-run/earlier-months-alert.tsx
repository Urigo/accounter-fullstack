import { Fragment, type ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { formatMonth } from '../../../helpers/payroll.js';
import { t } from '../../../i18n/index.js';
import type {
  EarlierMonthsAlert_preview$data,
  EarlierMonthsAlert_preview$key,
} from '../../../relay/__generated__/EarlierMonthsAlert_preview.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';

const previewFragment = graphql`
  fragment EarlierMonthsAlert_preview on PayrollPreview {
    missingMonths {
      month
      allWorkers
      workers {
        id
        name
      }
    }
    incompletePayslips {
      month
      allWorkers
      workers {
        id
        name
      }
    }
  }
`;

type EarlierMonth = EarlierMonthsAlert_preview$data['missingMonths'][number];

/**
 * In one line, that the month's year-to-date amounts leave out earlier months of the tax year; null
 * when they leave out none.
 */
export function earlierMonthsTitle({
  missingMonths,
  incompletePayslips,
}: Pick<EarlierMonthsAlert_preview$data, 'missingMonths' | 'incompletePayslips'>): string | null {
  if (missingMonths.length === 0 && incompletePayslips.length === 0) {
    return null;
  }
  return missingMonths.length > 1
    ? t('The year-to-date amounts leave out {count} earlier months', {
        count: missingMonths.length,
      })
    : t('The year-to-date amounts leave out an earlier month');
}

type Props = {
  preview: EarlierMonthsAlert_preview$key;
  /** whether the month has a stored run, which keeps its amounts until it is recalculated */
  hasRun: boolean;
};

/**
 * Tells the reviewer that the month's year-to-date amounts leave out an earlier month of the tax
 * year, and what to do about it. Only tells: finalizing by hand is the way on when a month can no
 * longer be entered, so nothing here holds a run back.
 */
export function EarlierMonthsAlert({ preview: previewKey, hasRun }: Props): ReactElement | null {
  const preview = useFragment(previewFragment, previewKey);
  const title = earlierMonthsTitle(preview);
  if (!title) {
    return null;
  }
  const { missingMonths, incompletePayslips } = preview;

  // A finalized payslip does not change, and the amounts after it continue from its own: a month
  // before it that it leaves out can no longer be added, one after it still can.
  const canBeAdded = missingMonths.some(({ month, workers }) =>
    workers.some(
      ({ id }) =>
        !incompletePayslips.some(
          payslips => payslips.month > month && payslips.workers.some(worker => worker.id === id),
        ),
    ),
  );

  return (
    <Alert className="border-amber-300 bg-amber-50" data-testid="earlier-months">
      <AlertTriangle className="size-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="space-y-2">
        {missingMonths.length > 0 && (
          <div>
            {t(
              'There is no payslip or salary record, so income tax is calculated as if nothing was earned:',
            )}
            <MonthList months={missingMonths} />
          </div>
        )}
        {canBeAdded && (
          <p>
            {t(
              'Generate the ledgers of the earlier salary charges, oldest month first, or enter the missing salary records.',
            )}{' '}
            {hasRun && t('Then recalculate the run.')}
          </p>
        )}
        {incompletePayslips.length > 0 && (
          <>
            <div>
              {t('The amounts continue from finalized payslips that leave out an earlier month:')}
              <MonthList months={incompletePayslips} />
            </div>
            <p>
              {t(
                'Finalized payslips cannot be changed, so a month before them is not added to the amounts, even if it is entered now.',
              )}
            </p>
          </>
        )}
        <p>
          {incompletePayslips.length > 0
            ? t(
                'Check the amounts before this month is finalized by hand. Any later month of the tax year has to be finalized by hand too.',
              )
            : t(
                'If a month can no longer be entered, check the amounts before this month is finalized by hand. Its payslips cannot be changed afterwards, and any later month of the tax year has to be finalized by hand too.',
              )}
        </p>
      </AlertDescription>
    </Alert>
  );
}

/** Months, each with the workers it is listed for unless they are everyone who worked in it. */
function MonthList({ months }: { months: readonly EarlierMonth[] }): ReactElement {
  return (
    <ul>
      {months.map(({ month, allWorkers, workers }) => (
        <li key={month}>
          <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.MONTH(month)}>
            {formatMonth(month)}
          </Link>
          {!allWorkers &&
            workers.map((worker, index) => (
              <Fragment key={worker.id}>
                {index === 0 ? ': ' : ', '}
                <Link
                  className="text-blue-700 hover:underline"
                  to={ROUTES.WORKERS.DETAIL(worker.id, 'payslips')}
                >
                  <bdi>{worker.name}</bdi>
                </Link>
              </Fragment>
            ))}
        </li>
      ))}
    </ul>
  );
}
