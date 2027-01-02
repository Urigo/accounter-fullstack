import type { ReactElement } from 'react';
import { FileText, ImageOff } from 'lucide-react';
import { EmployeeExpenseStatus } from '../../gql/schema-types.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { FilePicture } from '../common/file-picture.js';
import { Badge } from '../ui/badge.js';
import { statusLabel, type StatusOf } from './labels.js';

const STATUS_COLORS: Record<EmployeeExpenseStatus, string> = {
  [EmployeeExpenseStatus.Draft]: 'bg-gray-200 text-gray-800',
  [EmployeeExpenseStatus.Submitted]: 'bg-amber-100 text-amber-900',
  [EmployeeExpenseStatus.Rejected]: 'bg-red-100 text-red-900',
  [EmployeeExpenseStatus.Approved]: 'bg-blue-100 text-blue-900',
  [EmployeeExpenseStatus.Paid]: 'bg-green-100 text-green-900',
};

export function ExpenseStatusBadge({ expense }: { expense: StatusOf }): ReactElement {
  return (
    <Badge
      variant="outline"
      className={cn('border-transparent', STATUS_COLORS[expense.status])}
      data-status={expense.status}
    >
      {statusLabel(expense)}
    </Badge>
  );
}

/** The receipt, small, opening the file itself; says so when there is none. */
export function ReceiptThumbnail({
  expense,
  className,
}: {
  expense: { receiptUrl: string | null | undefined; receiptImageUrl: string | null | undefined };
  className?: string;
}): ReactElement {
  const frame = cn(
    'flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-gray-50 text-gray-500',
    className,
  );
  const url = expense.receiptUrl ?? expense.receiptImageUrl;
  if (!url) {
    return (
      <span className={cn(frame, 'border-dashed')} role="img" aria-label={t('No receipt')}>
        <ImageOff className="size-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={cn(frame, 'hover:border-gray-400')}
      aria-label={t('Open the receipt')}
      onClick={event => event.stopPropagation()}
    >
      <FilePicture
        src={expense.receiptImageUrl}
        alt=""
        loading="lazy"
        className="size-full object-cover"
        fallback={<FileText className="size-5" aria-hidden="true" />}
      />
    </a>
  );
}
