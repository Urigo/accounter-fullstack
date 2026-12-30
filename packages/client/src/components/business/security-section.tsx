import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { useUpdateSecurityBusinessTradability } from '@/hooks/use-update-security-business-tradability.js';
import { ltr, t } from '../../i18n/index.js';
import type { SecuritySectionQuery } from '../../relay/__generated__/SecuritySectionQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../relay/section-query.js';
import { asUrqlFragment } from '../../relay/shared-fragment-data.js';
import { DownloadCSVButton } from '../common/index.js';
import { SecurityAccountSelect } from '../securities/security-account-select.js';
import { SecurityDescriptorBadges } from '../securities/security-descriptor-badges.js';
import {
  securityExecutionsCsv,
  securityExecutionsFileName,
} from '../securities/security-executions-csv.js';
import {
  formatCostOfHolding,
  formatSecurityDate,
  formatSecurityDecimal,
  SecurityExecutionsTable,
} from '../securities/security-executions-table.js';
import { SecurityHeading } from '../securities/security-heading.js';
import { SecurityPriceCard } from '../securities/security-price-card.js';
import { SecurityPricesCard } from '../securities/security-prices-card.js';

/** The two groups a security is held in, as `isTradable` true and false */
const MARKETABLE = 'marketable';
const LONG_TERM_INVESTMENTS = 'long-term-investments';

const securitySectionQuery = graphql`
  query SecuritySectionQuery($businessId: UUID!, $financialAccountId: UUID) {
    securityBusinessHistory(businessId: $businessId, financialAccountId: $financialAccountId) {
      id
      accounts {
        id
        name
      }
      security {
        id
        isin
        symbol
        engName
        hebName
        isTradable
        currencyCode
        prices {
          id
          date
          price {
            formatted
            raw
            currency
          }
        }
        ...sharedFragments_SecurityDescriptorFields @relay(mask: false)
        identifiers {
          id
          type
          value
        }
      }
      position {
        id
        quantity
        averageCost {
          formatted
        }
        totalBought {
          formatted
        }
        totalSold {
          formatted
        }
        costBasis {
          id
          amount {
            formatted
            raw
            currency
          }
          coveredQuantity
          unknownCostQuantity
        }
        historyStartDate
        lastExecutionDate
      }
      executions {
        id
        charge {
          id
        }
        execution {
          id
          ...sharedFragments_SecurityExecutionFields @relay(mask: false)
          # Raw amounts and currencies, for the CSV export
          tradeGrossValue {
            raw
            currency
          }
          netValue {
            raw
            currency
          }
          netValueIls {
            raw
            currency
          }
          tradeCommission {
            raw
            currency
          }
          managementFees {
            raw
            currency
          }
          israelTaxValue {
            currency
          }
          foreignTaxValue {
            currency
          }
          israelTaxValueByPayments {
            currency
          }
          capitalTaxValue {
            currency
          }
        }
      }
    }
  }
`;

interface Props {
  businessId: string;
}

const Stat = ({ label, value }: { label: string; value: string }): ReactElement => (
  <div className="flex flex-col gap-1">
    <div className="text-xs uppercase tracking-wide text-gray-500">{label}</div>
    <div className="text-lg font-semibold">{value}</div>
  </div>
);

/** Fetches the tab as it opens, on all accounts (see `prefetchSectionQuery`). */
export function prefetchSecuritySection(businessId: string): Promise<void> | null {
  return prefetchSectionQuery<SecuritySectionQuery>(securitySectionQuery, {
    businessId,
    financialAccountId: null,
  });
}

export function SecuritySection({ businessId }: Props): ReactElement {
  const [accountId, setAccountId] = useState<string | null>(null);
  // Another account keeps the section in place until its numbers are in.
  const [{ data, fetching }, refetch] = useSectionQuery<SecuritySectionQuery>(
    securitySectionQuery,
    { businessId, financialAccountId: accountId },
    { keepPreviousData: true },
  );
  const { fetching: updatingTradability, updateSecurityBusinessTradability } =
    useUpdateSecurityBusinessTradability();

  const history = data?.securityBusinessHistory;
  const trades = useMemo(
    () => (history?.executions ?? []).map(({ execution }) => execution),
    [history],
  );
  // The export is what the table shows: the executions of the account picked, oldest first.
  const createExecutionsFile = useCallback(async () => {
    const { security, executions = [], accounts = [] } = history ?? {};
    return {
      fileContent: securityExecutionsCsv(
        executions.map(row => ({ execution: row.execution, chargeId: row.charge?.id })),
      ),
      fileName: securityExecutionsFileName(
        security?.symbol ?? security?.isin ?? businessId,
        accounts.find(account => account.id === accountId)?.name,
      ),
    };
  }, [history, accountId, businessId]);

  // Only the first load replaces the section: a refetch for another account keeps the picker
  // mounted and the previous numbers in place until the new ones land.
  if (fetching && !data) {
    return <div>{t('Loading security history...')}</div>;
  }

  if (!history) {
    return <div>{t('No security details found for this business')}</div>;
  }

  const { security, position, executions, accounts } = history;
  const accountName = accounts.find(account => account.id === accountId)?.name;
  const poalimKeys = security.identifiers
    .filter(identifier => identifier.type === 'POALIM_SECURITY_KEY')
    .map(identifier => identifier.value);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-4 space-y-0">
          <SecurityHeading
            name={security.engName ?? security.isin}
            symbol={security.symbol}
            hebName={security.hebName}
          >
            <SecurityDescriptorBadges security={asUrqlFragment(security)} />
          </SecurityHeading>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="security-group">{t('Group')}</Label>
              <Select
                value={security.isTradable ? MARKETABLE : LONG_TERM_INVESTMENTS}
                disabled={updatingTradability}
                onValueChange={async group => {
                  await updateSecurityBusinessTradability({
                    businessId,
                    isTradable: group === MARKETABLE,
                  });
                  refetch();
                }}
              >
                <SelectTrigger id="security-group" className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={MARKETABLE}>{t('Marketable')}</SelectItem>
                  <SelectItem value={LONG_TERM_INVESTMENTS}>
                    {t('Long-Term Investments')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <SecurityAccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Quantities can be fractional for ETFs and mutual funds. */}
            <Stat label={t('Current hold')} value={formatSecurityDecimal(position.quantity)} />
            <Stat label={t('Average cost')} value={ltr(position.averageCost?.formatted ?? '—')} />
            <Stat label={t('Total bought')} value={ltr(position.totalBought?.formatted ?? '—')} />
            <Stat label={t('Total sold')} value={ltr(position.totalSold?.formatted ?? '—')} />
            <Stat label={t('Cost of holding')} value={formatCostOfHolding(position.costBasis)} />
          </div>
          <div className="text-xs text-gray-400">
            {accountName && `${t('In {account} only.', { account: accountName })} `}
            {position.historyStartDate
              ? position.lastExecutionDate
                ? t(
                    'Added up from the scraped trades since {since}, last one {last}. The bank does not report a holding, so anything held before that date is not counted here.',
                    {
                      since: formatSecurityDate(position.historyStartDate),
                      last: formatSecurityDate(position.lastExecutionDate),
                    },
                  )
                : t(
                    'Added up from the scraped trades since {since}. The bank does not report a holding, so anything held before that date is not counted here.',
                    { since: formatSecurityDate(position.historyStartDate) },
                  )
              : t('No executions ingested for this security yet.')}
            {poalimKeys.length > 0 &&
              ` · ${t('Poalim key {keys}', { keys: poalimKeys.join(', ') })}`}
          </div>
        </CardContent>
      </Card>

      <SecurityPriceCard
        businessId={businessId}
        since={position.historyStartDate ?? null}
        enteredPrices={security.prices}
        trades={trades}
        costBasis={position.costBasis ?? null}
      />

      <SecurityPricesCard
        businessId={businessId}
        isTradable={security.isTradable}
        currencyCode={security.currencyCode ?? null}
        prices={security.prices}
        onChange={() => refetch()}
      />

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
          <div className="flex flex-col gap-1.5">
            <CardTitle>{t('Execution history')}</CardTitle>
            <CardDescription>
              {accountName
                ? t('Every ingested action in this security in {account}, oldest first', {
                    account: accountName,
                  })
                : t('Every ingested action in this security, oldest first')}
            </CardDescription>
          </div>
          <DownloadCSVButton
            createFileVariables={createExecutionsFile}
            label={t('Download execution history CSV')}
            buttonProps={{ size: 'icon', disabled: executions.length === 0 }}
          />
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <SecurityExecutionsTable
              withChargeLink
              rows={executions.map(row => ({
                execution: asUrqlFragment(row.execution),
                chargeId: row.charge?.id ?? null,
              }))}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
