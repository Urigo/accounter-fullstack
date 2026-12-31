import type { ReactElement } from 'react';
import { isRefund } from '../../../../helpers/business-trips.js';
import { t } from '../../../../i18n/index.js';

/**
 * Stands where an expense has no nights, class or days. A refund needs none: it lowers what the
 * others cost, so nothing is missing there.
 */
export const MissingDetail = ({
  amount,
}: {
  amount: { raw: number } | null | undefined;
}): ReactElement =>
  isRefund(amount) ? (
    <span className="text-gray-500">–</span>
  ) : (
    <span className="text-red-500">{t('Missing')}</span>
  );
