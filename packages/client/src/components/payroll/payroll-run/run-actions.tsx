import { useState, type ReactElement } from 'react';
import { Calculator, CheckCircle2, Lock, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PayrollRunStatus } from '../../../gql/graphql.js';
import type { PayrollMonth } from '../../../helpers/payroll.js';
import {
  useApprovePayrollRun,
  useCreatePayrollRun,
  useSubmitPayrollRunForReview,
} from '../../../hooks/use-payroll-run-mutations.js';
import { t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { Button } from '../../ui/button.js';
import { FinalizeRunDialog } from './finalize-dialog.js';

export type RunSummary = {
  status: PayrollRunStatus;
  charge?: { id: string } | null;
};

type Props = {
  month: PayrollMonth;
  run: RunSummary | null;
  isOwner: boolean;
  canReview: boolean;
  /** whether the month could be calculated (the engine is installed) */
  hasPreview: boolean;
  onChange: () => void;
};

/**
 * The next steps of the month's run, as the caller's role allows: the owner creates, recalculates,
 * submits, approves and finalizes; the accountant (payroll provider) approves.
 */
export function RunActions({
  month,
  run,
  isOwner,
  canReview,
  hasPreview,
  onChange,
}: Props): ReactElement | null {
  const [finalizing, setFinalizing] = useState(false);
  const create = useCreatePayrollRun();
  const submit = useSubmitPayrollRunForReview();
  const approve = useApprovePayrollRun();
  const busy = create.fetching || submit.fetching || approve.fetching;
  const status = run?.status ?? null;

  const act = async (action: (variables: { month: string }) => Promise<boolean>): Promise<void> => {
    if (await action({ month })) {
      onChange();
    }
  };

  if (status === PayrollRunStatus.Finalized) {
    return run?.charge ? (
      <Button asChild variant="outline">
        <Link to={ROUTES.CHARGES.DETAIL(run.charge.id)}>{t('Open the salary charge')}</Link>
      </Button>
    ) : null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="run-actions">
      {isOwner && (
        <Button
          variant={status ? 'outline' : 'default'}
          disabled={busy || !hasPreview}
          title={hasPreview ? undefined : t('The month cannot be calculated')}
          onClick={() => act(create.execute)}
        >
          <Calculator className="size-4" />
          {status ? t('Recalculate') : t('Create run')}
        </Button>
      )}
      {isOwner && status === PayrollRunStatus.Draft && (
        <Button variant="outline" disabled={busy} onClick={() => act(submit.execute)}>
          <Send className="size-4" />
          {t('Send for review')}
        </Button>
      )}
      {canReview && (status === PayrollRunStatus.Draft || status === PayrollRunStatus.InReview) && (
        <Button disabled={busy} onClick={() => act(approve.execute)}>
          <CheckCircle2 className="size-4" />
          {t('Approve')}
        </Button>
      )}
      {isOwner && status === PayrollRunStatus.Approved && (
        <Button onClick={() => setFinalizing(true)}>
          <Lock className="size-4" />
          {t('Finalize to salary charge')}
        </Button>
      )}
      {!isOwner && canReview && !status && (
        <span className="text-sm text-gray-500">
          {t('Waiting for the owner to create the run')}
        </span>
      )}
      {!isOwner && status === PayrollRunStatus.Approved && (
        <span className="text-sm text-gray-500">{t('Approved; the owner finalizes it')}</span>
      )}
      {finalizing && (
        <FinalizeRunDialog
          open={finalizing}
          onOpenChange={setFinalizing}
          month={month}
          onFinalized={onChange}
        />
      )}
    </div>
  );
}
