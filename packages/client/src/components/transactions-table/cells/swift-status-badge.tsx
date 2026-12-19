import type { ReactElement } from 'react';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import { Badge } from '../../ui/badge.js';

type SwiftTransferState = 'PENDING' | 'AWAITING_FOREIGN_BANK' | 'DONE' | 'CANCELLED' | 'UNKNOWN';

const LOOKS: Record<SwiftTransferState, { label: string; className: string } | null> = {
  PENDING: { label: t('Transfer pending'), className: 'bg-gray-100 text-gray-700' },
  AWAITING_FOREIGN_BANK: {
    label: t('Awaiting foreign bank'),
    className: 'bg-amber-100 text-amber-800',
  },
  // A completed transfer is the normal end state: nothing to point at.
  DONE: null,
  CANCELLED: { label: t('Transfer cancelled'), className: 'bg-red-100 text-red-700' },
  UNKNOWN: { label: t('Transfer status unknown'), className: 'bg-gray-100 text-gray-700' },
};

/**
 * Where the foreign (SWIFT) transfer a transaction came from stands at the bank. Nothing when it
 * is done; hovering shows the bank's own description.
 */
export function SwiftStatusBadge({
  status,
}: {
  status: { state: SwiftTransferState; description?: string | null };
}): ReactElement | null {
  const look = LOOKS[status.state];
  if (!look) return null;
  return (
    <Badge
      variant="secondary"
      className={cn('ms-2 text-xs font-semibold', look.className)}
      title={status.description ?? undefined}
    >
      {look.label}
    </Badge>
  );
}
