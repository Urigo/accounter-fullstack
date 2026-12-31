import { type ReactElement } from 'react';
import { Currency } from '../../../gql/graphql.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { Indicator } from '../../ui/indicator.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableAmountFields on Charge {
    id
    __typename
    totalAmount {
      raw
      currency
    }
    ... on CreditcardBankCharge {
      validCreditCardAmount
    }
  }
`;

export type AmountProps = {
  amount?: {
    value: number;
    currency: Currency;
    shouldValidate: boolean;
    isValid?: boolean;
  };
};

export const Amount = ({ amount }: AmountProps): ReactElement | null => {
  if (!amount) {
    return null;
  }
  const { value, currency, shouldValidate, isValid } = amount;
  return (
    <Indicator
      inline
      size={12}
      disabled={isValid === undefined || isValid}
      processing={shouldValidate && isValid === undefined}
      color="red"
    >
      <p
        className={
          (value ?? 0) > 0 ? 'whitespace-nowrap text-green-700' : 'whitespace-nowrap text-red-500'
        }
      >
        <bdi dir="ltr">{formatAmountWithCurrency(value, currency)}</bdi>
      </p>
    </Indicator>
  );
};
