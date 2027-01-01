import type { ReactElement } from 'react';
import { ReceiptText } from 'lucide-react';
import { Link } from 'react-router';
import { useDocumentsToIssue } from '../../hooks/use-documents-to-issue.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { Tooltip } from '../common/tooltip.js';

/** The badge itself: how many payments wait for a receipt, opening the oldest one's preview. */
export function ReceiptsToIssueBadgeView({ count }: { count: number }): ReactElement | null {
  if (count === 0) {
    return null;
  }
  const payments =
    count === 1
      ? t('1 payment waiting for a receipt')
      : t('{count} payments waiting for a receipt', { count });
  const openOldest =
    count === 1
      ? t('1 payment waiting for a receipt: open the oldest')
      : t('{count} payments waiting for a receipt: open the oldest', { count });
  return (
    <Tooltip asChild content={openOldest}>
      <Link
        to={ROUTES.DOCUMENTS.RECEIPTS_TO_ISSUE(true)}
        aria-label={payments}
        className="flex h-8 items-center gap-1 rounded-full bg-emerald-100 px-2.5 text-sm font-medium text-emerald-900 hover:bg-emerald-200"
        data-slot="receipts-to-issue-badge"
      >
        <ReceiptText className="size-4" />
        <span>{count.toLocaleString()}</span>
        <span className="hidden xl:inline">{t('to issue')}</span>
      </Link>
    </Tooltip>
  );
}

/**
 * How many income charges in the business scope wait for a receipt, read again whenever a document
 * is issued. Hidden when there are none, like the badges beside it.
 */
export function ReceiptsToIssueBadge(): ReactElement | null {
  return <ReceiptsToIssueBadgeView count={useDocumentsToIssue()?.receipts ?? 0} />;
}
