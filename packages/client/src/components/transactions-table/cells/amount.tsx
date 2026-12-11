import type { ReactElement } from 'react';
import { formatStringifyAmount } from '../../../helpers/index.js';
import { Badge } from '../../ui/badge.js';
import type { TransactionsTableRowType } from '../columns.js';
import { SwiftStatusBadge } from './swift-status-badge.js';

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
      {amount?.formatted}
      {isFee && (
        <Badge variant="secondary" className="ml-2 text-xs font-semibold">
          Fee
        </Badge>
      )}
      {transaction.swiftStatus && <SwiftStatusBadge status={transaction.swiftStatus} />}
      <br />
      {transaction.cryptoExchangeRate && (
        <span
          style={{
            color: 'gray',
            marginLeft: '0.5rem',
          }}
        >
          {`(Rate: ${transaction.cryptoExchangeRate.rate})`}
          <br />
          {amount?.raw
            ? `${formatStringifyAmount(amount.raw * transaction.cryptoExchangeRate.rate)}$`
            : null}
        </span>
      )}
    </div>
  );
};
