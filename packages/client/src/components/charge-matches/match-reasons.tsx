import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { Badge } from '../ui/badge.js';

/** What a suggested charge has in common with the charge it is suggested for, as the server names it */
function reasonLabel(reason: string): string | null {
  switch (reason) {
    case 'SAME_AMOUNT':
      return t('Same amount');
    case 'AMOUNT_BEFORE_FEES':
      return t('Same amount before bank fees');
    case 'CONVERTED_AMOUNT':
      return t('Same amount at the exchange rate');
    case 'SAME_BUSINESS':
      return t('Same business');
    case 'DOCUMENT_NUMBER':
      return t('Document number in the payment details');
    case 'CLOSE_DATE':
      return t('Close dates');
    case 'OWN_ACCOUNT_TRANSFER':
      return t('Other side of a transfer between your accounts');
    default:
      // A reason this version of the app does not know yet
      return null;
  }
}

type Props = {
  reasons: readonly string[];
  className?: string;
};

/**
 * Why a charge is suggested as a match: one badge per thing it has in common with the charge the
 * user is looking at. The document number comes first and stands out, as it is the strongest sign.
 */
export const MatchReasons = ({ reasons, className }: Props): ReactElement | null => {
  const labelled = reasons
    .map(reason => ({ reason, label: reasonLabel(reason) }))
    .filter((entry): entry is { reason: string; label: string } => entry.label !== null)
    .sort((a, b) => Number(isStrong(b.reason)) - Number(isStrong(a.reason)));

  if (labelled.length === 0) {
    return null;
  }

  return (
    <ul
      className={`flex flex-wrap gap-1 ${className ?? ''}`}
      aria-label={t('Why this match is suggested')}
      data-testid="match-reasons"
    >
      {labelled.map(({ reason, label }) => (
        <li key={reason}>
          <Badge variant={isStrong(reason) ? 'default' : 'secondary'}>{label}</Badge>
        </li>
      ))}
    </ul>
  );
};

function isStrong(reason: string): boolean {
  return reason === 'DOCUMENT_NUMBER' || reason === 'OWN_ACCOUNT_TRANSFER';
}
