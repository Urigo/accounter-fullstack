import type { ReactElement } from 'react';
import { formatStringifyAmount } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { Badge } from '../../ui/badge.js';
import type { TransactionsTableRowType } from '../columns.js';
import { SwiftStatusBadge } from './swift-status-badge.js';
import { SwiftTransferDetailsButton } from './swift-transfer-details.js';

type Props = {
  transaction: TransactionsTableRowType;
};

export const Amount = ({ transaction }: Props): ReactElement => {
  const amount = 'amount' in transaction ? transaction.amount : undefined;
  const { isFee } = transaction;

  return (
    <div
      style={{
        color: Number(amount?.raw) > 0 ? 'green' : 'red',
        whiteSpace: 'nowrap',
      }}
    >
      <bdi dir="ltr">{amount?.formatted}</bdi>
      {isFee && (
        <Badge variant="secondary" className="ms-2 text-xs font-semibold">
          {t('Fee')}
        </Badge>
      )}
      {transaction.swiftStatus && (
        <>
          <SwiftStatusBadge status={transaction.swiftStatus} />
          <SwiftTransferDetailsButton transactionId={transaction.id} />
        </>
      )}
      <br />
      {transaction.cryptoExchangeRate && (
        <span
          style={{
            color: 'gray',
            marginInlineStart: '0.5rem',
          }}
        >
          {t('(Rate: {rate})', { rate: transaction.cryptoExchangeRate.rate })}
          <br />
          <bdi dir="ltr">
            {amount?.raw
              ? `${formatStringifyAmount(amount.raw * transaction.cryptoExchangeRate.rate)}$`
              : null}
          </bdi>
        </span>
      )}
    </div>
  );
};
