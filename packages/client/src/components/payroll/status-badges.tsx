import type { ReactElement } from 'react';
import {
  PayrollAuditSeverity,
  PayrollMonthInputsStatus,
  PayrollRunStatus,
} from '../../gql/schema-types.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Badge } from '../ui/badge.js';

const RUN_STATUS: Record<PayrollRunStatus, { label: string; className: string }> = {
  [PayrollRunStatus.Draft]: { label: t('Draft'), className: 'bg-gray-100 text-gray-800' },
  [PayrollRunStatus.InReview]: { label: t('In review'), className: 'bg-amber-100 text-amber-900' },
  [PayrollRunStatus.Approved]: { label: t('Approved'), className: 'bg-blue-100 text-blue-900' },
  [PayrollRunStatus.Finalized]: { label: t('Finalized'), className: 'bg-green-100 text-green-900' },
};

export function RunStatusBadge({ status }: { status: PayrollRunStatus }): ReactElement {
  const { label, className } = RUN_STATUS[status] ?? { label: status, className: '' };
  return (
    <Badge variant="outline" className={cn('border-transparent', className)}>
      {label}
    </Badge>
  );
}

const INPUTS_STATUS: Record<PayrollMonthInputsStatus, { label: string; className: string }> = {
  [PayrollMonthInputsStatus.Draft]: { label: t('Draft'), className: 'bg-gray-100 text-gray-800' },
  [PayrollMonthInputsStatus.Submitted]: {
    label: t('Submitted'),
    className: 'bg-amber-100 text-amber-900',
  },
  [PayrollMonthInputsStatus.Approved]: {
    label: t('Approved'),
    className: 'bg-green-100 text-green-900',
  },
};

export function InputsStatusBadge({ status }: { status: PayrollMonthInputsStatus }): ReactElement {
  const { label, className } = INPUTS_STATUS[status] ?? { label: status, className: '' };
  return (
    <Badge variant="outline" className={cn('border-transparent', className)}>
      {label}
    </Badge>
  );
}

const SEVERITY: Record<PayrollAuditSeverity, { label: string; className: string }> = {
  [PayrollAuditSeverity.Error]: { label: t('Error'), className: 'bg-red-100 text-red-900' },
  [PayrollAuditSeverity.Warning]: { label: t('Warning'), className: 'bg-amber-100 text-amber-900' },
  [PayrollAuditSeverity.Info]: { label: t('Info'), className: 'bg-blue-100 text-blue-900' },
};

export function SeverityBadge({ severity }: { severity: PayrollAuditSeverity }): ReactElement {
  const { label, className } = SEVERITY[severity] ?? { label: severity, className: '' };
  return (
    <Badge variant="outline" className={cn('border-transparent', className)}>
      {label}
    </Badge>
  );
}

/** Steps of a run, in order, for the lifecycle strip. */
export const RUN_STEPS: PayrollRunStatus[] = [
  PayrollRunStatus.Draft,
  PayrollRunStatus.InReview,
  PayrollRunStatus.Approved,
  PayrollRunStatus.Finalized,
];

export function RunLifecycle({ status }: { status: PayrollRunStatus | null }): ReactElement {
  const reached = status ? RUN_STEPS.indexOf(status) : -1;
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label={t('Run status')}>
      <li
        className={cn(
          'rounded-full px-2 py-1',
          status ? 'bg-gray-100 text-gray-500' : 'bg-gray-900 text-white',
        )}
      >
        {t('Preview')}
      </li>
      {RUN_STEPS.map((step, index) => (
        <li key={step} className="flex items-center gap-2">
          <span className="text-gray-300 rtl:-scale-x-100">→</span>
          <span
            aria-current={index === reached ? 'step' : undefined}
            className={cn(
              'rounded-full px-2 py-1',
              index < reached && 'bg-gray-100 text-gray-500',
              index === reached && 'bg-gray-900 text-white',
              index > reached && 'text-gray-400',
            )}
          >
            {RUN_STATUS[step].label}
          </span>
        </li>
      ))}
    </ol>
  );
}
