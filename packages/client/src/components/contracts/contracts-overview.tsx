import { useCallback, useDeferredValue, useMemo, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useSearchParams } from 'react-router';
import { formatTimelessDateString } from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';
import type { ContractsOverview_contracts$key } from '../../relay/__generated__/ContractsOverview_contracts.graphql.js';
import { PageLayout } from '../layout/page-layout.js';
import { Button } from '../ui/button.js';
import { ContractFormPanel, type ContractFormTarget } from './contract-form-panel.js';
import {
  contractsFilterParams,
  describeContracts,
  isInView,
  matchesFilter,
  readContractsFilter,
  sortContracts,
  sortOf,
  summarizeContracts,
  VIEWS,
  type ContractsFilter,
  type ContractsView,
} from './contracts-model.js';
import { ContractsTable } from './contracts-table.js';
import { ContractsToolbar, SelectionBar } from './contracts-toolbar.js';
import { ContractsTotals } from './contracts-totals.js';
import { IssueDocumentsModal } from './issue-documents-modal.js';

type Props = {
  contracts: ContractsOverview_contracts$key;
  /** Reads the list again, after a contract was added to it. */
  refetch: () => Promise<void>;
};

/**
 * The client contracts of a business: what they are worth, which need someone's attention, and the
 * list. The filters are applied here, so a view or a search answers at once.
 */
export function ContractsOverview({ contracts: contractsKey, refetch }: Props): ReactElement {
  const contracts = useFragment(
    graphql`
      fragment ContractsOverview_contracts on Contract @relay(plural: true) {
        id
        isActive
        client {
          id
          originalBusiness {
            id
            name
          }
        }
        purchaseOrders
        startDate
        endDate
        amount {
          raw
          currency
        }
        annualValue {
          raw
          currency
        }
        billingCycle
        documentType
        product
        plan
        operationsLimit
        msCloud
        remarks
        issueBlocker
      }
    `,
    contractsKey,
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = useMemo(() => readContractsFilter(searchParams), [searchParams]);
  const setFilter = useCallback(
    (next: ContractsFilter) =>
      setSearchParams(contractsFilterParams(next), { replace: true, preventScrollReset: true }),
    [setSearchParams],
  );

  const today = formatTimelessDateString(new Date());
  const items = useMemo(() => describeContracts(contracts, today), [contracts, today]);
  const summary = useMemo(() => summarizeContracts(items), [items]);
  // Typing stays quick: the rows may follow a moment later.
  const shownFilter = useDeferredValue(filter);
  const matching = useMemo(
    () => items.filter(item => matchesFilter(item, shownFilter)),
    [items, shownFilter],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        VIEWS.map(view => [view, matching.filter(item => isInView(item, view)).length]),
      ) as Record<ContractsView, number>,
    [matching],
  );
  const shown = useMemo(
    () =>
      sortContracts(
        matching.filter(item => isInView(item, shownFilter.view)),
        sortOf(shownFilter),
      ),
    [matching, shownFilter],
  );

  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Only what is on screen: documents must never be issued for a row a filter has hidden.
  const selected = useMemo(
    () =>
      shown
        .filter(({ contract }) => checked.has(contract.id) && !contract.issueBlocker)
        .map(({ contract }) => contract.id),
    [shown, checked],
  );
  const [form, setForm] = useState<ContractFormTarget | null>(null);
  const [issuing, setIssuing] = useState<readonly string[] | null>(null);

  return (
    <PageLayout
      title={t('Contracts')}
      description={t('What clients have signed for, what it is worth and what is due for renewal')}
      headerActions={
        <Button onClick={() => setForm({ mode: 'new' })}>
          <Plus className="size-4" />
          {t('New Contract')}
        </Button>
      }
    >
      <ContractsTotals
        summary={summary}
        onShowAttention={() => setFilter({ view: 'attention', search: '' })}
      />
      <ContractsToolbar filter={filter} counts={counts} setFilter={setFilter} />
      <ContractsTable
        items={shown}
        allItems={items}
        today={today}
        selected={selected}
        setChecked={setChecked}
        sort={sortOf(filter)}
        onSort={sort => setFilter({ ...filter, sort })}
        onOpenForm={setForm}
        onIssue={id => setIssuing([id])}
      />
      {selected.length > 0 && (
        <SelectionBar
          count={selected.length}
          onClear={() => setChecked(new Set())}
          onIssue={() => setIssuing(selected)}
        />
      )}
      {form && (
        <ContractFormPanel
          target={form}
          onClose={() => setForm(null)}
          onSaved={() => void refetch()}
        />
      )}
      {issuing && <IssueDocumentsModal contractIds={issuing} onClose={() => setIssuing(null)} />}
    </PageLayout>
  );
}
