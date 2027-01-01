import type { ReactElement } from 'react';
import { Signature } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { formatTimelessDateString } from '../../helpers/dates.js';
import { useHeaderTasks } from '../../hooks/use-header-tasks.js';
import { t } from '../../i18n/index.js';
import type { ContractReminders_contracts$key } from '../../relay/__generated__/ContractReminders_contracts.graphql.js';
import { RelayProvider } from '../../relay/relay-provider.js';
import { ROUTES } from '../../router/routes.js';
import { contractsFilterParams, describeContracts } from '../contracts/contracts-model.js';
import { attentionText, termNote } from '../contracts/contracts-text.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

/** The Contracts page's list of what needs attention, or only what it has of one client. */
const contractsToHandle = (client = ''): string =>
  `${ROUTES.BUSINESSES.CONTRACTS}?${contractsFilterParams({ view: 'attention', search: client })}`;

/**
 * The contracts that need attention, by the same rule as the Contracts page, in a menu: whose, why,
 * and when it ends. The first to end come first. Hidden when there are none.
 */
export function ContractRemindersMenu({
  contracts: contractsKey,
}: {
  contracts: ContractReminders_contracts$key;
}): ReactElement | null {
  const contracts = useFragment(
    graphql`
      fragment ContractReminders_contracts on Contract @relay(plural: true) {
        id
        isActive
        client {
          id
          originalBusiness {
            id
            name
          }
        }
        product
        startDate
        endDate
        amount {
          raw
        }
        issueBlocker
      }
    `,
    contractsKey,
  );
  const today = formatTimelessDateString(new Date());
  const items = describeContracts(contracts, today)
    .filter(({ attention }) => attention.length > 0)
    .sort((a, b) => a.contract.endDate.localeCompare(b.contract.endDate));
  const count = items.length;
  if (count === 0) {
    return null;
  }
  const label =
    count === 1
      ? t('1 contract needs attention')
      : t('{count} contracts need attention', { count });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        title={label}
        className="flex h-8 items-center gap-1 rounded-full bg-violet-100 px-2.5 text-sm font-medium text-violet-900 hover:bg-violet-200"
        data-slot="contract-reminders"
      >
        <Signature className="size-4" />
        <span>{count.toLocaleString()}</span>
        <span className="hidden 2xl:inline">{count === 1 ? t('contract') : t('contracts')}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t('Contracts that need attention')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.map(item => {
          const { contract, attention, renewal } = item;
          const { name } = contract.client.originalBusiness;
          const texts = attention.map(attentionText);
          const labels = texts.map(({ label }) => label);
          return (
            <DropdownMenuItem key={contract.id} asChild>
              <Link
                to={contractsToHandle(name)}
                title={texts.map(({ reason }) => reason).join('\n')}
                className="flex items-start justify-between gap-4"
              >
                <span className="flex min-w-0 flex-col items-start">
                  <span className="max-w-full truncate" dir="auto">
                    {name}
                  </span>
                  <span className="text-xs text-hc-warning">
                    {(renewal ? [...labels, t('Renewed')] : labels).join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {termNote(item, today)}
                </span>
              </Link>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to={contractsToHandle()}>{t('Show them in Contracts')}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ContractReminders(): ReactElement | null {
  const contracts = useHeaderTasks()?.contracts;
  return contracts ? (
    <RelayProvider>
      <ContractRemindersMenu contracts={contracts} />
    </RelayProvider>
  ) : null;
}
