import { useCallback, useState, type ReactElement } from 'react';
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
    return <div>Loading security history...</div>;
  }

  if (!history) {
    return <div>No security details found for this business</div>;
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
              <Label htmlFor="security-group">Group</Label>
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
                  <SelectItem value={MARKETABLE}>Marketable</SelectItem>
                  <SelectItem value={LONG_TERM_INVESTMENTS}>Long-Term Investments</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <SecurityAccountSelect accounts={accounts} value={accountId} onChange={setAccountId} />
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Quantities can be fractional for ETFs and mutual funds. */}
            <Stat label="Current hold" value={formatSecurityDecimal(position.quantity)} />
            <Stat label="Average cost" value={position.averageCost?.formatted ?? '—'} />
            <Stat label="Total bought" value={position.totalBought?.formatted ?? '—'} />
            <Stat label="Total sold" value={position.totalSold?.formatted ?? '—'} />
            <Stat label="Cost of holding" value={formatCostOfHolding(position.costBasis)} />
          </div>
          <div className="text-xs text-gray-400">
            {accountName && `In ${accountName} only. `}
            {position.historyStartDate
              ? `Added up from the scraped trades since ${formatSecurityDate(position.historyStartDate)}` +
                (position.lastExecutionDate
                  ? `, last one ${formatSecurityDate(position.lastExecutionDate)}`
                  : '') +
                '. The bank does not report a holding, so anything held before that date is not counted here.'
              : 'No executions ingested for this security yet.'}
            {poalimKeys.length > 0 && ` · Poalim key ${poalimKeys.join(', ')}`}
          </div>
        </CardContent>
      </Card>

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
            <CardTitle>Execution history</CardTitle>
            <CardDescription>
              {accountName
                ? `Every ingested action in this security in ${accountName}, oldest first`
                : 'Every ingested action in this security, oldest first'}
            </CardDescription>
          </div>
          <DownloadCSVButton
            createFileVariables={createExecutionsFile}
            label="Download execution history CSV"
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
