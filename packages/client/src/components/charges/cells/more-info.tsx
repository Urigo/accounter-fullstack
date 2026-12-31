import { useMemo, type ReactElement, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  BookText,
  FileText,
  ReceiptText,
  TrendingDown,
  type LucideIcon,
} from 'lucide-react';
import type { ChargeType } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { Tooltip } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import { DiscussionCounter, type DiscussionCounts } from '../discussions/discussion-counter.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableMoreInfoFields on Charge {
    id
    metadata {
      transactionsCount
      documentsCount
      ledgerCount
      miscExpensesCount
      depreciationRecordsCount
    }
    validationData {
      missingInfo
    }
    discussionSummary {
      total
      open
    }
  }
`;

export type MoreInfoProps = {
  chargeId: string;
  type: ChargeType;
  isTransactionsMissing?: boolean;
  isDocumentsMissing?: boolean;
  info?: {
    transactionsCount: number;
    documentsCount: number;
    ledgerCount: number;
    miscExpensesCount: number;
    depreciationRecordsCount: number;
    invalidLedger?: 'VALID' | 'DIFF' | 'INVALID' | 'NOT_CHECKED';
  };
  /**
   * The charge's discussions, and those on the documents and transactions it holds. Undefined until
   * they arrive (All Charges reads them as a deferred part of the row).
   */
  discussions?: DiscussionCounts;
};

export const MoreInfo = ({
  type,
  isTransactionsMissing,
  isDocumentsMissing,
  info,
  discussions,
}: MoreInfoProps): ReactElement => {
  const shouldHaveDocuments = useMemo((): boolean => {
    switch (type) {
      case 'BusinessTripCharge':
      case 'ConversionCharge':
      case 'DividendCharge':
      case 'InternalTransferCharge':
      case 'SalaryCharge':
      case 'MonthlyVatCharge':
      case 'BankDepositCharge':
      case 'ForeignSecuritiesCharge':
      case 'CreditcardBankCharge':
      case 'FinancialCharge':
        return false;
      default:
        return true;
    }
  }, [type]);

  const shouldHaveTransactions = useMemo((): boolean => {
    switch (type) {
      case 'FinancialCharge':
        return false;
      default:
        return true;
    }
  }, [type]);

  const isTransactionsError = useMemo(
    () => shouldHaveTransactions && isTransactionsMissing,
    [shouldHaveTransactions, isTransactionsMissing],
  );

  const isDocumentsError = useMemo(
    () => shouldHaveDocuments && isDocumentsMissing,
    [shouldHaveDocuments, isDocumentsMissing],
  );

  const ledgerStatus = info?.invalidLedger;

  const counters: CounterProps[] = [];

  if (isTransactionsError || info?.transactionsCount || shouldHaveTransactions) {
    const count = info?.transactionsCount ?? 0;
    counters.push({
      name: t('Transactions'),
      icon: ArrowLeftRight,
      count,
      highlighted: !count && shouldHaveTransactions,
      dot: isTransactionsError ? { color: 'red' } : undefined,
      hint: isTransactionsError
        ? t('Missing: this charge should have a bank transaction')
        : undefined,
    });
  }

  if (isDocumentsError || info?.documentsCount) {
    counters.push({
      name: t('Documents'),
      icon: FileText,
      count: info?.documentsCount ?? 0,
      highlighted: !!isDocumentsMissing && shouldHaveDocuments,
      dot: isDocumentsError ? { color: 'red' } : undefined,
      hint: isDocumentsError ? t('Missing: this charge should have documents') : undefined,
    });
  }

  counters.push({
    name: t('Ledger records'),
    icon: BookText,
    count: info?.ledgerCount ?? 0,
    dot:
      ledgerStatus === 'VALID' || ledgerStatus === 'NOT_CHECKED'
        ? undefined
        : { color: ledgerStatus === 'DIFF' ? 'orange' : 'red', processing: !ledgerStatus },
    hint: LEDGER_HINTS[ledgerStatus ?? 'PENDING'],
  });

  if (info?.miscExpensesCount) {
    counters.push({ name: t('Misc expenses'), icon: ReceiptText, count: info.miscExpensesCount });
  }

  if (info?.depreciationRecordsCount) {
    counters.push({
      name: t('Depreciation records'),
      icon: TrendingDown,
      count: info.depreciationRecordsCount,
    });
  }

  return (
    <div className="flex gap-2 pt-1">
      {counters.map(counter => (
        <Counter key={counter.name} {...counter} />
      ))}
      <DiscussionCounter summary={discussions} />
    </div>
  );
};

const LEDGER_HINTS: Record<'VALID' | 'DIFF' | 'INVALID' | 'NOT_CHECKED' | 'PENDING', string> = {
  VALID: t('Balanced'),
  DIFF: t('Differs from the records the charge would generate now'),
  INVALID: t('Failed validation: expand the charge to see why'),
  NOT_CHECKED: t('Not checked: select only the business that owns this charge to check its ledger'),
  PENDING: t('Validating…'),
};

type CounterProps = {
  /** What is counted, as the tooltip and screen readers name it. */
  name: string;
  icon: LucideIcon;
  count: number;
  /** Something is missing: the counter is tinted, as the capsule was highlighted before. */
  highlighted?: boolean;
  /** The status dot in the corner; none when there is nothing to report. */
  dot?: { color: 'red' | 'orange'; processing?: boolean };
  /** A line on the counter's status, below its name and count in the tooltip. */
  hint?: ReactNode;
};

/** One small icon-and-number chip. Hovering or focusing it says what it counts. */
function Counter({ name, icon: Icon, count, highlighted, dot, hint }: CounterProps): ReactElement {
  const counter = (
    <Tooltip
      asChild
      content={
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">
            {name}: {count}
          </span>
          {hint && <span>{hint}</span>}
        </div>
      }
    >
      <button
        type="button"
        aria-label={`${name}: ${count}`}
        // The row toggles on click elsewhere; the counter only explains itself.
        onClick={event => event.stopPropagation()}
        className={cn(
          'inline-flex cursor-default items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium tabular-nums',
          highlighted
            ? 'border-orange-200 bg-orange-50 text-orange-800'
            : 'border-border bg-muted text-foreground',
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {count}
      </button>
    </Tooltip>
  );
  // Most counters have no dot; they skip the wrapper, which is a few nodes on every row.
  return dot ? (
    <Indicator inline size={8} color={dot.color} processing={dot.processing}>
      {counter}
    </Indicator>
  ) : (
    counter
  );
}
