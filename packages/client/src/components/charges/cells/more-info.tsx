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
import { cn } from '../../../lib/utils.js';
import { DragFile, Tooltip } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
    invalidLedger?: 'VALID' | 'DIFF' | 'INVALID';
  };
  /** Refreshes the charge once documents dropped on the cell have uploaded. */
  onChange?: () => void;
};

export const MoreInfo = ({
  chargeId,
  type,
  isTransactionsMissing,
  isDocumentsMissing,
  info,
  onChange,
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
      name: 'Transactions',
      icon: ArrowLeftRight,
      count,
      highlighted: !count && shouldHaveTransactions,
      dot: isTransactionsError ? { color: 'red' } : undefined,
      hint: isTransactionsError ? 'Missing: this charge should have a bank transaction' : undefined,
    });
  }

  if (isDocumentsError || info?.documentsCount) {
    counters.push({
      name: 'Documents',
      icon: FileText,
      count: info?.documentsCount ?? 0,
      highlighted: !!isDocumentsMissing && shouldHaveDocuments,
      dot: isDocumentsError ? { color: 'red' } : undefined,
      hint: isDocumentsError ? 'Missing: this charge should have documents' : undefined,
    });
  }

  counters.push({
    name: 'Ledger records',
    icon: BookText,
    count: info?.ledgerCount ?? 0,
    dot:
      ledgerStatus === 'VALID'
        ? undefined
        : { color: ledgerStatus === 'DIFF' ? 'orange' : 'red', processing: !ledgerStatus },
    hint: LEDGER_HINTS[ledgerStatus ?? 'PENDING'],
  });

  if (info?.miscExpensesCount) {
    counters.push({ name: 'Misc expenses', icon: ReceiptText, count: info.miscExpensesCount });
  }

  if (info?.depreciationRecordsCount) {
    counters.push({
      name: 'Depreciation records',
      icon: TrendingDown,
      count: info.depreciationRecordsCount,
    });
  }

  return (
    <DragFile chargeId={chargeId} onChange={onChange}>
      <div className="flex flex-wrap gap-2 pt-1">
        {counters.map(counter => (
          <Counter key={counter.name} {...counter} />
        ))}
      </div>
    </DragFile>
  );
};

const LEDGER_HINTS: Record<'VALID' | 'DIFF' | 'INVALID' | 'PENDING', string> = {
  VALID: 'Balanced',
  DIFF: 'Differs from the records the charge would generate now',
  INVALID: 'Failed validation: expand the charge to see why',
  PENDING: 'Validating…',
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
  return (
    <Indicator inline size={8} disabled={!dot} color={dot?.color} processing={dot?.processing}>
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
    </Indicator>
  );
}
