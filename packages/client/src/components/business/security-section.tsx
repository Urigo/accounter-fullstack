import { useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Label } from '@/components/ui/label.js';
import { Switch } from '@/components/ui/switch.js';
import { BusinessSecuritySectionDocument } from '@/gql/graphql.js';
import { useUpdateSecurityBusinessTradability } from '@/hooks/use-update-security-business-tradability.js';
import { SecurityAccountSelect } from '../securities/security-account-select.js';
import { SecurityDescriptorBadges } from '../securities/security-descriptor-badges.js';
import {
  formatSecurityDate,
  formatSecurityDecimal,
  SecurityExecutionsTable,
} from '../securities/security-executions-table.js';
import { SecurityHeading } from '../securities/security-heading.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessSecuritySection($businessId: UUID!, $financialAccountId: UUID) {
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
        ...SecurityDescriptorFields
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
          ...SecurityExecutionFields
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

export function SecuritySection({ businessId }: Props): ReactElement {
  const [accountId, setAccountId] = useState<string | null>(null);
  const [{ data, fetching }, refetch] = useQuery({
    query: BusinessSecuritySectionDocument,
    variables: { businessId, financialAccountId: accountId },
  });
  const { fetching: updatingTradability, updateSecurityBusinessTradability } =
    useUpdateSecurityBusinessTradability();

  // Only the first load replaces the section: a refetch for another account keeps the picker
  // mounted and the previous numbers in place until the new ones land.
  if (fetching && !data) {
    return <div>Loading security history...</div>;
  }

  const history = data?.securityBusinessHistory;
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
            <SecurityDescriptorBadges security={security} />
          </SecurityHeading>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="security-is-tradable"
                checked={security.isTradable}
                disabled={updatingTradability}
                onCheckedChange={async isTradable => {
                  await updateSecurityBusinessTradability({ businessId, isTradable });
                  refetch({ requestPolicy: 'network-only' });
                }}
              />
              <Label htmlFor="security-is-tradable">Tradable (סחיר)</Label>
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

      <Card>
        <CardHeader>
          <CardTitle>Execution history</CardTitle>
          <CardDescription>
            {accountName
              ? `Every ingested action in this security in ${accountName}, oldest first`
              : 'Every ingested action in this security, oldest first'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <SecurityExecutionsTable
              withChargeLink
              rows={executions.map(row => ({
                execution: row.execution,
                chargeId: row.charge?.id ?? null,
              }))}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
