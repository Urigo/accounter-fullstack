import type { ReactElement } from 'react';
import { AlertCircle } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import {
  BusinessTripUncategorizedTransactionsFieldsFragmentDoc,
  UncategorizedTransactionsTableAmountFieldsFragmentDoc,
  type BusinessTripUncategorizedTransactionsFieldsFragment,
} from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import { ltr, t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import {
  Account,
  Counterparty,
  DebitDate,
  Description,
  EventDate,
  SourceID,
} from '../../../transactions-table/cells-legacy/index.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { Tooltip } from '../../tooltip.js';
import { CategorizeExpense } from '../buttons/categorize-expense.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripUncategorizedTransactionsFields on BusinessTrip {
    id
    uncategorizedTransactions {
      transaction {
        id
        eventDate
        chargeId
        amount {
          raw
        }
        ...TransactionsTableEventDateFields
        ...TransactionsTableDebitDateFields
        ...TransactionsTableAccountFields
        ...TransactionsTableDescriptionFields
        ...TransactionsTableSourceIDFields
        ...TransactionsTableEntityFields
      }
      ...UncategorizedTransactionsTableAmountFields
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripUncategorizedTransactionsFieldsFragmentDoc>;
  onChange: () => void;
}

export const UncategorizedTransactions = ({ data, onChange }: Props): ReactElement => {
  const { uncategorizedTransactions, id } = getFragmentData(
    BusinessTripUncategorizedTransactionsFieldsFragmentDoc,
    data,
  );

  if (!uncategorizedTransactions?.length) {
    // oxlint-disable-next-line react/jsx-no-useless-fragment
    return <></>;
  }

  return (
    <div className="flex flex-col gap-2 mt-5">
      <Table className="border">
        <TableHeader>
          <TableRow>
            <TableHead>{t('Event Date')}</TableHead>
            <TableHead>{t('Debit Date')}</TableHead>
            <TableHead>{t('Amount')}</TableHead>
            <TableHead />
            <TableHead>{t('Account')}</TableHead>
            <TableHead>{t('Description')}</TableHead>
            <TableHead>Reference#</TableHead>
            <TableHead>{t('Counterparty')}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {(
            uncategorizedTransactions as Array<
              Exclude<
                BusinessTripUncategorizedTransactionsFieldsFragment['uncategorizedTransactions'][number],
                null
              >
            >
          )
            .sort((a, b) => a.transaction.eventDate.localeCompare(b.transaction.eventDate))
            .map(uncategorizedTransaction => (
              <TableRow key={uncategorizedTransaction.transaction.id}>
                <EventDate data={uncategorizedTransaction.transaction} />
                <DebitDate data={uncategorizedTransaction.transaction} />
                <Amount data={uncategorizedTransaction} />
                <TableCell>
                  <Link
                    to={ROUTES.CHARGES.DETAIL(uncategorizedTransaction.transaction.chargeId)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={event => event.stopPropagation()}
                    className="inline-flex items-center font-semibold"
                  >
                    {t('To Charge')}
                  </Link>
                </TableCell>
                <Account data={uncategorizedTransaction.transaction} />
                <Description data={uncategorizedTransaction.transaction} />
                <SourceID data={uncategorizedTransaction.transaction} />
                <Counterparty data={uncategorizedTransaction.transaction} />
                <TableCell>
                  <CategorizeExpense
                    businessTripId={id}
                    transactionId={uncategorizedTransaction.transaction.id}
                    onChange={onChange}
                    defaultAmount={uncategorizedTransaction.transaction.amount.raw}
                  />
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  );
};

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment UncategorizedTransactionsTableAmountFields on UncategorizedTransaction {
    transaction {
      id
      amount {
        raw
        formatted
      }
      cryptoExchangeRate {
        rate
      }
    }
    categorizedAmount {
      raw
      formatted
    }
    errors
  }
`;

type AmountProps = {
  data: FragmentType<typeof UncategorizedTransactionsTableAmountFieldsFragmentDoc>;
};

export const Amount = ({ data }: AmountProps): ReactElement => {
  const { transaction, categorizedAmount, errors } = getFragmentData(
    UncategorizedTransactionsTableAmountFieldsFragmentDoc,
    data,
  );
  const amount = 'amount' in transaction ? transaction.amount : undefined;

  const categorizedAmountDiff =
    amount?.raw !== categorizedAmount.raw && categorizedAmount.raw !== 0;

  return (
    <TableCell>
      <div
        className="flex flex-col whitespace-nowrap"
        style={{
          color: Number(amount?.raw) > 0 ? 'green' : 'red',
        }}
      >
        <div className="flex gap-1">
          <bdi dir="ltr">{amount?.formatted}</bdi>
          {errors.length > 0 && <ErrorsPopover errors={errors} />}
        </div>
        {categorizedAmountDiff && (
          <div className="text-gray-500 ms-2">
            {t('{amount} categorized', { amount: ltr(categorizedAmount.formatted) })}
          </div>
        )}
        {transaction.cryptoExchangeRate && (
          <div className="text-gray-500 ms-2">
            {t('(Rate: {rate})', { rate: transaction.cryptoExchangeRate.rate })}
            <br />
            <bdi dir="ltr">
              {amount?.raw
                ? `${formatStringifyAmount(amount.raw * transaction.cryptoExchangeRate.rate)}$`
                : null}
            </bdi>
          </div>
        )}
      </div>
    </TableCell>
  );
};

export const ErrorsPopover = ({ errors }: { errors: string[] }): ReactElement => (
  // Was a Mantine `Popover` held open by mouseenter/mouseleave with `pointerEvents: 'none'` on
  // the dropdown — a tooltip in all but name. It is one now, so the hand-rolled open state and
  // the two handlers go away and it picks up the keyboard and touch behaviour Radix provides.
  <Tooltip
    side="bottom"
    className="max-w-50 whitespace-normal text-red-500"
    content={
      <ul>
        {errors.map((error, i) => (
          <li key={i} className="text-sm">
            {serverText(error)}
          </li>
        ))}
      </ul>
    }
    asChild
  >
    {/*
      `asChild` with an explicit button: without it TooltipTrigger renders a bare <button>
      around the icon, and an SVG on its own gives that button no accessible name. The
      Mantine popover it replaced was not focusable at all, so the keyboard path is new.
    */}
    <button type="button" aria-label={t('Show transaction errors')}>
      <AlertCircle />
    </button>
  </Tooltip>
);
