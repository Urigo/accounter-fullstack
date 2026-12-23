import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink, type StepLink } from '../step-with-link.js';

interface Step05aProps extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

/**
 * The reports group the books by sort code and IRS code, so every tax category and business has to
 * carry the right ones before they are generated. The review itself is manual: this step links to
 * the two directories, narrowed to what the audited year's ledger uses, and records when it is done.
 */
export function Step05aValidateCodes({ adminBusinessId, year, ...props }: Step05aProps) {
  const links: StepLink[] = [
    { label: t('Review Tax Categories'), href: ROUTES.TAX_CATEGORIES.USED_IN_YEAR(year) },
    { label: t('Review Businesses'), href: ROUTES.BUSINESSES.FILTERED({ usedInYear: year }) },
  ];

  return (
    <StepWithLink
      {...props}
      stepId={props.id}
      adminBusinessId={adminBusinessId}
      year={year}
      links={links}
    />
  );
}
