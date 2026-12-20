import { useMemo, useState } from 'react';
import { ROUTES } from '../../../../../router/routes.js';
import { TaxRulingConditionsBase } from '../../../../reports/corporate-tax-ruling-compliance-report/conditions-base.js';
import { Button } from '../../../../ui/button.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink } from '../step-with-link.js';

interface Step14Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step14TaxComplianceReport({ adminBusinessId, year, ...props }: Step14Props) {
  const complianceReportHref = useMemo(
    () => ROUTES.REPORTS.CORPORATE_TAX_RULING_COMPLIANCE(year),
    [year],
  );
  // the conditions read the year's ledger: load them when asked
  const [showConditions, setShowConditions] = useState(false);

  return (
    <StepWithLink
      {...props}
      stepId="14"
      adminBusinessId={adminBusinessId}
      year={year}
      description="For Yossi's review"
      links={[{ label: 'Open Tax Compliance Report', href: complianceReportHref }]}
    >
      <div className="mt-3 flex flex-col gap-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-fit"
          onClick={() => setShowConditions(current => !current)}
        >
          {showConditions ? 'Hide' : 'Show'} the tax ruling conditions and their base
        </Button>
        {showConditions && <TaxRulingConditionsBase year={year} ownerId={adminBusinessId} />}
      </div>
    </StepWithLink>
  );
}
