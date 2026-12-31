import { useState, type ReactElement } from 'react';
import { ListPlus } from 'lucide-react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { InsertMiscExpenseModalQuery } from '../../../relay/__generated__/InsertMiscExpenseModalQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { InsertMiscExpense, Tooltip } from '../index.js';

const insertMiscExpenseModalQuery = graphql`
  query InsertMiscExpenseModalQuery($transactionId: UUID!) {
    transactionsByIDs(transactionIDs: [$transactionId]) {
      id
      chargeId
      amount {
        raw
        currency
      }
      eventDate
      effectiveDate
      exactEffectiveDate
      counterparty {
        id
      }
    }
  }
`;

interface Props {
  chargeId: string;
  transactionId: string;
  onDone?: () => void;
}

export const InsertMiscExpenseModal = ({
  onDone,
  transactionId,
  chargeId,
}: Props): ReactElement => {
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: transactionData, fetching: fetchingTransaction } =
    useFormQuery<InsertMiscExpenseModalQuery>(
      insertMiscExpenseModalQuery,
      {
        transactionId,
      },
      { pause: !dialogOpen || !transactionId },
    );

  const transaction = transactionData?.transactionsByIDs[0];

  function onInsertDone(): void {
    setDialogOpen(false);
    onDone?.();
  }
  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <Tooltip content={t('Insert Related Misc Expense')}>
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7.5" disabled={fetchingTransaction}>
            <ListPlus className="size-5" />
          </Button>
        </DialogTrigger>
      </Tooltip>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{t('Insert Misc Expense')}</DialogTitle>
        </DialogHeader>
        {transaction && (
          <InsertMiscExpense
            onDone={onInsertDone}
            chargeId={chargeId}
            defaultValues={{
              amount: transaction?.amount.raw ? Math.abs(transaction?.amount.raw) : undefined,
              currency: transaction?.amount.currency,
              invoiceDate: transaction?.eventDate,
              valueDate:
                transaction?.exactEffectiveDate || transaction?.effectiveDate
                  ? new Date(transaction.exactEffectiveDate ?? transaction.effectiveDate!)
                  : undefined,
              creditorId:
                (transaction?.amount.raw ?? 0) > 0 ? transaction?.counterparty?.id : undefined,
              debtorId:
                (transaction?.amount.raw ?? 0) < 0 ? transaction?.counterparty?.id : undefined,
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
