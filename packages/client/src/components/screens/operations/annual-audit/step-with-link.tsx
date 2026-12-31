import { useEffect, type ReactElement, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { useAnnualAuditStep } from '../../../../hooks/use-annual-audit-step.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { BaseStepCard, type BaseStepProps } from './step-base.js';

export interface StepLink {
  label: string;
  href: string;
}

interface StepWithLinkProps extends BaseStepProps {
  stepId: string;
  adminBusinessId?: string;
  year: number;
  /** The screens to review for this step, each opened in a new tab */
  links: StepLink[];
  /**
   * Whether the step's own check passes. Until it does, the step can't be marked done, and a step
   * marked done earlier shows as in progress.
   */
  ready?: boolean;
  /** Shown while "Mark as Done" is disabled */
  notReadyMessage?: string;
  /** Whether "Mark as Done" is enabled; defaults to `ready` (e.g. false while the check loads) */
  canMarkDone?: boolean;
  /** Shown under the step's description */
  footer?: ReactNode;
}

export function StepWithLink({
  stepId,
  adminBusinessId,
  year,
  links,
  ready = true,
  notReadyMessage,
  canMarkDone = ready,
  ...props
}: StepWithLinkProps): ReactElement {
  const {
    status: manualStatus,
    saving,
    fetchingStatus,
    handleMarkDone,
    handleUnmark,
  } = useAnnualAuditStep({
    stepId,
    adminBusinessId,
    year,
  });
  const status = !ready && manualStatus === 'completed' ? 'in-progress' : manualStatus;

  const { onStatusChange, id } = props;
  useEffect(() => onStatusChange?.(id, status), [status, onStatusChange, id]);

  return (
    <BaseStepCard {...props} status={status}>
      {adminBusinessId && !fetchingStatus && (
        <div className="px-6 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            {links.map(link => (
              <Button key={link.href} variant="outline" size="sm" asChild>
                <a href={link.href} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} className="me-1.5" />
                  {link.label}
                </a>
              </Button>
            ))}
            {manualStatus === 'completed' ? (
              <Button variant="ghost" size="sm" disabled={saving} onClick={handleUnmark}>
                {t('Unmark')}
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={saving || !canMarkDone}
                onClick={handleMarkDone}
              >
                {t('Mark as Done')}
              </Button>
            )}
          </div>
          {!canMarkDone && notReadyMessage && (
            <p className="mt-2 text-sm text-muted-foreground">{notReadyMessage}</p>
          )}
        </div>
      )}
    </BaseStepCard>
  );
}
