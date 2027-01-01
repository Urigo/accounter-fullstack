import { useMemo } from 'react';
import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink } from '../step-with-link.js';

interface Step13Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step13TaxReport({ adminBusinessId, year, ...props }: Step13Props) {
  const taxReportHref = useMemo(() => ROUTES.REPORTS.TAX(year), [year]);

  return (
    <StepWithLink
      {...props}
      stepId="13"
      adminBusinessId={adminBusinessId}
      year={year}
      description={t('Review and export the tax report for the year')}
      links={[
        { label: t('Open Tax Report'), href: taxReportHref },
        { label: t('Open the document to sign'), href: ROUTES.REPORTS.TAX_DOCUMENT(year) },
      ]}
    />
  );
}
