import { useState } from 'react';
import { ROUTES } from '@/router/routes.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { BalanceChargeModal } from '../../../../common/modals/balance-charge-modal.js';
import { BaseStepCard, type StepStatus } from '../step-base.js';

export function MigratingSubsteps({
  year,
  adminBusinessId,
  balanceChargeId,
}: {
  year: number;
  adminBusinessId: string;
  balanceChargeId: string | null;
}) {
  const dynamicReportHref = ROUTES.REPORTS.DYNAMIC_REPORT({
    fromDate: `${year - 1}-01-01` as TimelessDateString,
    toDate: `${year - 1}-12-31` as TimelessDateString,
    ownerIds: [adminBusinessId],
  });
  const [balanceChargeModalOpen, setBalanceChargeModalOpen] = useState(false);

  const subStatus: StepStatus = balanceChargeId ? 'completed' : 'pending';

  return (
    <BaseStepCard
      id="3a"
      title={t('Enter Opening Balances')}
      description={t(
        'Create a balance charge and save the opening balance snapshot template to import prior-year balances',
      )}
      status={subStatus}
      level={1}
      actions={[
        balanceChargeId
          ? {
              label: t('Balance Charge'),
              href: ROUTES.CHARGES.DETAIL(balanceChargeId),
            }
          : {
              label: t('Create Balance Charge'),
              onClick: () => setBalanceChargeModalOpen(true),
            },
        {
          label: t('Upload Dynamic Report'),
          href: dynamicReportHref,
          disabled: true,
        },
      ]}
      disabled={false}
      savedSteps={undefined}
    >
      <BalanceChargeModal
        open={balanceChargeModalOpen}
        onOpenChange={setBalanceChargeModalOpen}
        onClose={() => setBalanceChargeModalOpen(false)}
      />
    </BaseStepCard>
  );
}
