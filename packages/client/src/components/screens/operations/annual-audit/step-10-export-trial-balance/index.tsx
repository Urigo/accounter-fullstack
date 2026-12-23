import { useMemo } from 'react';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink } from '../step-with-link.js';

interface Step10Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step10ExportTrialBalance({ adminBusinessId, year, ...props }: Step10Props) {
  const fromDate = `${year}-01-01` as TimelessDateString;
  const toDate = `${year}-12-31` as TimelessDateString;

  // A 1 January from date makes the report show opening and closing balances: balance-sheet
  // accounts carry their balance forward, profit and loss accounts open at zero.
  const trialBalanceHref = useMemo(
    () =>
      ROUTES.REPORTS.TRIAL_BALANCE({
        fromDate,
        toDate,
        ownerIds: adminBusinessId ? [adminBusinessId] : undefined,
      }),
    [fromDate, toDate, adminBusinessId],
  );

  return (
    <StepWithLink
      {...props}
      stepId="10"
      adminBusinessId={adminBusinessId}
      year={year}
      description={t(
        "Download the year-end trial balance CSV (opening balance, the year's debit and credit, closing balance per account) for future validations",
      )}
      links={[{ label: t('Open Trial Balance Report'), href: trialBalanceHref }]}
    />
  );
}
