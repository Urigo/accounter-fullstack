import type { ReactElement } from 'react';
import { CalendarCheck, TriangleAlert, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { ChargesTableErrorsFieldsFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { t } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { Card } from '../ui/card.js';
import { AdminContextTaxCategoryDialog } from './admin-context-tax-category-dialog.js';
import { GeneralFeesSuggestionButton } from './general-fees-suggestion-button.js';
import { SecuritiesTaxCategoryDialog } from './securities-tax-category-dialog.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableErrorsFields on Charge {
    id
    generalFeesSuggestion {
      taxCategory {
        id
        name
      }
    }
    # The same argument as the ledger section, so validate compares against the stored result.
    errorsLedger: ledger(generateIfMissing: true) {
      exchangeRateGaps {
        entity {
          id
          name
        }
        from
        to
        fromAmount
        toAmount
        date
        appliedRate
        officialRate
        gapPercent
        exceedsThreshold
        thresholdPercent
      }
      validate {
        errors
        warnings
        missingSecuritiesTaxCategories
        missingAdminContextTaxCategories
        missingSecurityPrices {
          year
          count
        }
        missingFinancialAccountTaxCategories {
          currency
          ownerId
          nonTradable
          account {
            id
            name
          }
        }
      }
    }
  }
`;

type RateGap = {
  entity: { name: string };
  from: string;
  to: string;
  fromAmount: number;
  toAmount: number;
  date: string;
  appliedRate: number;
  officialRate: number;
  gapPercent: number;
  thresholdPercent: number;
};

const amount = (value: number): string =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** e.g. "Acme: EUR 100.00 settled as USD 110.00 on 2025-01-15, at 1.1000 USD/EUR; official 1.0500 (+4.8%, over 2%)" */
export function describeRateGap(gap: RateGap): string {
  const sign = gap.gapPercent > 0 ? '+' : '';
  return t(
    '{name}: {from} {fromAmount} settled as {to} {toAmount} on {date}, at {appliedRate} {to}/{from}; official {officialRate} ({sign}{gapPercent}%, over {thresholdPercent}%)',
    {
      name: gap.entity.name,
      from: gap.from,
      fromAmount: amount(gap.fromAmount),
      to: gap.to,
      toAmount: amount(gap.toAmount),
      date: gap.date,
      appliedRate: gap.appliedRate.toFixed(4),
      officialRate: gap.officialRate.toFixed(4),
      sign,
      gapPercent: gap.gapPercent.toFixed(1),
      thresholdPercent: gap.thresholdPercent,
    },
  );
}

interface Props {
  data?: FragmentType<typeof ChargesTableErrorsFieldsFragmentDoc>;
  /** Called once a missing configuration was set, so the charge can be refetched */
  onChange?: () => void;
}

export const ChargeErrors = ({ data, onChange }: Props): ReactElement | null => {
  const charge = getFragmentData(ChargesTableErrorsFieldsFragmentDoc, data);
  const errors = charge?.errorsLedger?.validate?.errors ?? [];
  const warnings = charge?.errorsLedger?.validate?.warnings ?? [];
  const missingSecuritiesTaxCategories =
    charge?.errorsLedger?.validate?.missingSecuritiesTaxCategories ?? [];
  const missingAdminContextTaxCategories =
    charge?.errorsLedger?.validate?.missingAdminContextTaxCategories ?? [];
  const missingAccountTaxCategories =
    charge?.errorsLedger?.validate?.missingFinancialAccountTaxCategories ?? [];
  const flaggedRateGaps = (charge?.errorsLedger?.exchangeRateGaps ?? []).filter(
    gap => gap.exceedsThreshold,
  );
  const missingSecurityPrices = charge?.errorsLedger?.validate?.missingSecurityPrices;
  const generalFeesSuggestion = charge?.generalFeesSuggestion;
  const hasErrors =
    errors.length > 0 ||
    missingSecuritiesTaxCategories.length > 0 ||
    missingAdminContextTaxCategories.length > 0 ||
    missingAccountTaxCategories.length > 0 ||
    !!missingSecurityPrices;

  return charge &&
    (hasErrors || warnings.length > 0 || flaggedRateGaps.length > 0 || generalFeesSuggestion) ? (
    // Mantine's `Paper shadow="xs" p="md"` carried its own 16px padding; shadcn's Card
    // carries none. `List withPadding` indented by theme.spacing.xl (32px), and its
    // list-style-position was inside with no padding of its own.
    <Card className="p-4 shadow-xs">
      {hasErrors && (
        <>
          <div className="text-red-500">{t('Errors:')}</div>
          <ul className="list-disc list-inside ps-8 text-sm">
            {errors.map((error, i) => (
              <li key={i} className="text-red-500">
                {serverText(error)}
              </li>
            ))}
          </ul>
        </>
      )}
      {warnings.length > 0 && (
        <div className={hasErrors ? 'pt-3' : undefined}>
          <div className="flex items-center gap-1.5 text-amber-600">
            <TriangleAlert className="size-4" aria-hidden="true" />
            {t('Warnings:')}
          </div>
          <ul className="list-disc list-inside ps-8 text-sm text-amber-700">
            {warnings.map((warning, i) => (
              <li key={i}>{serverText(warning)}</li>
            ))}
          </ul>
        </div>
      )}
      {generalFeesSuggestion && (
        <div className={hasErrors || warnings.length > 0 ? 'pt-3' : undefined}>
          <div className="text-red-500">
            {t('Only fee transactions: a charge of fees alone has no counterparty or documents.')}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-3 ps-8">
            <GeneralFeesSuggestionButton
              chargeId={charge.id}
              taxCategory={generalFeesSuggestion.taxCategory}
              onDone={onChange}
            />
          </div>
        </div>
      )}
      {flaggedRateGaps.length > 0 && (
        <div
          className={hasErrors || warnings.length > 0 || generalFeesSuggestion ? 'pt-3' : undefined}
        >
          <div className="flex items-center gap-1.5 text-amber-600">
            <TriangleAlert className="size-4" aria-hidden="true" />
            {t('Exchange rate far from the official rate:')}
          </div>
          <ul className="list-disc list-inside ps-8 text-sm text-amber-700">
            {flaggedRateGaps.map(gap => (
              <li key={`${gap.entity.id}-${gap.from}-${gap.to}`}>{describeRateGap(gap)}</li>
            ))}
          </ul>
        </div>
      )}
      {missingAccountTaxCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-3 ps-8">
          {missingAccountTaxCategories.map(({ account, currency, ownerId, nonTradable }) => (
            <Button
              key={`${account.id}-${currency}${nonTradable ? '-non-tradable' : ''}`}
              size="sm"
              variant="outline"
              asChild
            >
              <Link to={ROUTES.BUSINESSES.EDIT_FINANCIAL_ACCOUNT(ownerId, account.id, currency)}>
                <Wallet className="size-4" aria-hidden="true" />
                {nonTradable
                  ? t('Set {currency} Long-Term Investments tax category for {account}', {
                      currency,
                      account: account.name,
                    })
                  : t('Set {currency} tax category for {account}', {
                      currency,
                      account: account.name,
                    })}
              </Link>
            </Button>
          ))}
        </div>
      )}
      {missingSecurityPrices && (
        <div className="flex flex-wrap items-center gap-2 pt-3 ps-8">
          <Button size="sm" variant="outline" asChild>
            <Link to={ROUTES.SECURITIES_YEAR_END_PRICES(missingSecurityPrices.year)}>
              <CalendarCheck className="size-4" aria-hidden="true" />
              {missingSecurityPrices.count === 1
                ? t('Set 1 missing 31/12/{year} price', { year: missingSecurityPrices.year })
                : t('Set {count} missing 31/12/{year} prices', {
                    count: missingSecurityPrices.count,
                    year: missingSecurityPrices.year,
                  })}
            </Link>
          </Button>
        </div>
      )}
      {missingAdminContextTaxCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-3 ps-8">
          {missingAdminContextTaxCategories.map(role => (
            <AdminContextTaxCategoryDialog
              key={role}
              role={role}
              chargeId={charge.id}
              onDone={onChange}
            />
          ))}
        </div>
      )}
      {missingSecuritiesTaxCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-3 ps-8">
          {missingSecuritiesTaxCategories.map(taxCategoryKey => (
            <SecuritiesTaxCategoryDialog
              key={taxCategoryKey}
              taxCategoryKey={taxCategoryKey}
              chargeId={charge.id}
              onDone={onChange}
            />
          ))}
        </div>
      )}
    </Card>
  ) : null;
};
