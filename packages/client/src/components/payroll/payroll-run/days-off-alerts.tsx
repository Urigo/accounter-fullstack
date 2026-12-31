import type { ReactElement } from 'react';
import { CalendarClock, Check, ShieldAlert } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { useApproveMonthInputs } from '../../../hooks/use-payroll-run-mutations.js';
import { t } from '../../../i18n/index.js';
import type {
  DaysOffAlerts_preview$data,
  DaysOffAlerts_preview$key,
} from '../../../relay/__generated__/DaysOffAlerts_preview.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';

const previewFragment = graphql`
  fragment DaysOffAlerts_preview on PayrollPreview {
    unapprovedInputs {
      id
      vacationDays
      sickDays
      reserveDays
      submittedAt
      worker {
        id
        name
      }
    }
    unreportedWorkers {
      id
      name
      hasLogin
    }
  }
`;

function daysOffText(input: DaysOffAlerts_preview$data['unapprovedInputs'][number]): string {
  if (input.vacationDays || input.sickDays || input.reserveDays) {
    return t('{vacation} vacation, {sick} sick, {reserve} reserve duty', {
      vacation: input.vacationDays,
      sick: input.sickDays,
      reserve: input.reserveDays,
    });
  }
  return input.submittedAt ? t('no days off') : t('removed the days they had logged');
}

function WorkerLink({ worker }: { worker: { id: string; name: string } }): ReactElement {
  return (
    <Link className="text-blue-700 hover:underline" to={ROUTES.WORKERS.DETAIL(worker.id, 'inputs')}>
      {worker.name}
    </Link>
  );
}

type Props = {
  month: string;
  preview: DaysOffAlerts_preview$key;
  /** the owner approves; the accountant only reads */
  canApprove: boolean;
  onApproved: () => void;
};

/** What the employees reported of the month's days off and is not approved yet, and who has not reported. */
export function DaysOffAlerts({ month, preview, canApprove, onApproved }: Props): ReactElement {
  const { unapprovedInputs, unreportedWorkers } = useFragment(previewFragment, preview);
  const { fetching: approving, execute: approve } = useApproveMonthInputs();

  return (
    <>
      {unapprovedInputs.length > 0 && (
        <Alert className="border-amber-300 bg-amber-50" data-testid="unapproved-inputs">
          <ShieldAlert className="size-4" />
          <AlertTitle>
            {unapprovedInputs.length > 1
              ? t('{count} employees reported their days off, waiting for approval', {
                  count: unapprovedInputs.length,
                })
              : t('1 employee reported their days off, waiting for approval')}
          </AlertTitle>
          <AlertDescription className="space-y-2">
            <ul>
              {unapprovedInputs.map(input => (
                <li key={input.id}>
                  <WorkerLink worker={input.worker} />: {daysOffText(input)}
                </li>
              ))}
            </ul>
            <p>
              {t(
                'The calculation counts them before they are approved too. Correct a wrong one on the employee’s page.',
              )}
            </p>
            {canApprove && (
              <Button
                size="sm"
                variant="outline"
                disabled={approving}
                onClick={async () => {
                  // Only those listed: a report that arrives meanwhile was not seen yet
                  const workerIds = unapprovedInputs.map(input => input.worker.id);
                  if (await approve({ month, workerIds })) {
                    onApproved();
                  }
                }}
              >
                <Check className="size-4" />
                {unapprovedInputs.length > 1 ? t('Approve all') : t('Approve')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {unreportedWorkers.length > 0 && (
        <Alert data-testid="unreported-days">
          <CalendarClock className="size-4" />
          <AlertTitle>
            {unreportedWorkers.length > 1
              ? t('{count} employees have not reported their days off yet', {
                  count: unreportedWorkers.length,
                })
              : t('1 employee has not reported their days off yet')}
          </AlertTitle>
          <AlertDescription className="space-y-2">
            <ul>
              {unreportedWorkers.map(worker => (
                <li key={worker.id}>
                  <WorkerLink worker={worker} />
                  {!worker.hasLogin && ` (${t('no access to My payroll yet')})`}
                </li>
              ))}
            </ul>
            <p>{t('In My payroll they log their days off, or report that they had none.')}</p>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
