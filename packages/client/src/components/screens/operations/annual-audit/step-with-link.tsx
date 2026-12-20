import { useEffect, type ReactElement, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { useAnnualAuditStep } from '../../../../hooks/use-annual-audit-step.js';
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
  /** More of the step, shown under its links */
  children?: ReactNode;
}

export function StepWithLink({
  stepId,
  adminBusinessId,
  year,
  links,
  children,
  ...props
}: StepWithLinkProps): ReactElement {
  const { status, saving, fetchingStatus, handleMarkDone, handleUnmark } = useAnnualAuditStep({
    stepId,
    adminBusinessId,
    year,
  });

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
                  <ExternalLink size={16} className="mr-1.5" />
                  {link.label}
                </a>
              </Button>
            ))}
            {status === 'completed' ? (
              <Button variant="ghost" size="sm" disabled={saving} onClick={handleUnmark}>
                Unmark
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled={saving} onClick={handleMarkDone}>
                Mark as Done
              </Button>
            )}
          </div>
          {children}
        </div>
      )}
    </BaseStepCard>
  );
}
