import { type ReactElement } from 'react';
import { Currency } from '../../../gql/graphql.js';
import { formatAmountWithCurrency } from '../../../helpers/index.js';
import { ltr, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableVatFields on Charge {
    id
    vat {
      raw
    }
    totalAmount {
      raw
      currency
    }
    validationData {
      missingInfo
    }
  }
`;

export type VatProps = {
  value?: number;
  currency?: Currency;
  missingInfo?: boolean;
  amountValue?: number;
};

/**
 * The charge's VAT, as a small line under its amount: "VAT ₪17.00", or "VAT missing" when the
 * charge's validation reports it missing.
 */
export const Vat = ({
  value,
  currency,
  amountValue,
  missingInfo,
}: VatProps): ReactElement | null => {
  const isLocalCurrencyButNoVat = value == null && currency === Currency.Ils;
  const vatIsNegativeToAmount =
    ((value ?? 0) > 0 && (amountValue ?? 0) < 0) || ((value ?? 0) < 0 && (amountValue ?? 0) > 0);
  const isError = isLocalCurrencyButNoVat || vatIsNegativeToAmount;

  if (missingInfo) {
    // The words say it, so there is no red dot as well.
    return (
      <span className="whitespace-nowrap text-xs font-medium text-orange-700">
        {t('VAT missing')}
      </span>
    );
  }
  if (value == null || !currency) {
    return isError ? (
      <span className="whitespace-nowrap text-xs font-medium text-red-600">{t('No VAT')}</span>
    ) : null;
  }
  return (
    <span
      className={cn(
        'whitespace-nowrap text-xs tabular-nums',
        isError ? 'font-medium text-red-600' : 'text-muted-foreground',
      )}
    >
      {t('VAT {amount}', { amount: ltr(formatAmountWithCurrency(value, currency)) })}
    </span>
  );
};
