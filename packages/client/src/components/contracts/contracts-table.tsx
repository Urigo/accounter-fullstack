import { Fragment, useState, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  MoreVertical,
} from 'lucide-react';
import { Link } from 'react-router';
import type { ContractIssueBlocker } from '../../gql/schema-types.js';
import { productName, standardBillingCycle, standardPlan } from '../../helpers/contracts.js';
import { formatTimelessDate, type TimelessDateString } from '../../helpers/dates.js';
import { getDocumentNameFromType } from '../../helpers/documents.js';
import { formatCompactNumber } from '../../helpers/numbers.js';
import { useUpdateContract } from '../../hooks/use-update-contract.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { ROUTES } from '../../router/routes.js';
import { isRowToggleClick } from '../charges/row-toggle-click.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import type { ContractFormTarget } from './contract-form-panel.js';
import {
  daysBetween,
  type Attention,
  type Contract,
  type ContractItem,
  type SortKey,
} from './contracts-model.js';
import { wholeAmount } from './contracts-totals.js';

/** What a phone has no room for as columns: the open row has all of it. */
const WIDE_ONLY = 'hidden md:table-cell';
const COLUMNS = 9;
const LATE = 'text-hc-warning';

const day = (date: string): string => formatTimelessDate(date as TimelessDateString);

const BLOCKER_TEXT: Record<ContractIssueBlocker, string> = {
  CLIENT_NOT_IN_GREEN_INVOICE: t(
    'The client has no Green Invoice id, so no document can be issued',
  ),
  MISSING_PRODUCT: t('No product is set, so no document can be issued'),
  MISSING_PLAN: t('No plan is set, so no document can be issued'),
};

function termNote({ contract, stage }: ContractItem, today: string): string {
  if (stage === 'inactive') {
    return '';
  }
  if (stage === 'upcoming') {
    return t('Starts in {days} days', { days: daysBetween(today, contract.startDate) });
  }
  const left = daysBetween(today, contract.endDate);
  if (left === 0) {
    return t('Ends today');
  }
  return left > 0
    ? t('{days} days left', { days: left })
    : t('Ended {days} days ago', { days: -left });
}

function attentionLabel(attention: Attention): { label: string; reason: string } {
  switch (attention.kind) {
    case 'ended':
      return {
        label: t('Past its end'),
        reason: t('It ended and is still active, so it can still be billed'),
      };
    case 'ending':
      return { label: t('Renew soon'), reason: t('It ends soon and nothing follows it') };
    case 'blocked':
      return { label: t("Can't be billed"), reason: BLOCKER_TEXT[attention.blocker] };
    case 'zero':
      return { label: t('No amount'), reason: t('Its amount is zero') };
  }
}

function Status({ item: { stage, attention, renewal } }: { item: ContractItem }): ReactElement {
  if (stage === 'inactive') {
    return <Badge variant="secondary">{t('Inactive')}</Badge>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {attention.map(entry => {
        const { label, reason } = attentionLabel(entry);
        return (
          <Badge
            key={entry.kind}
            title={reason}
            className="border-transparent bg-hc-warning-bg text-hc-warning"
          >
            {label}
          </Badge>
        );
      })}
      {attention.length === 0 && (
        <Badge variant="outline">{stage === 'upcoming' ? t('Upcoming') : t('Active')}</Badge>
      )}
      {renewal && <Badge variant="outline">{t('Renewed')}</Badge>}
    </div>
  );
}

function SortableHead({
  label,
  by,
  sort,
  onSort,
  className,
}: {
  label: string;
  by: SortKey;
  sort: { by: SortKey; descending: boolean };
  onSort: (sort: { by: SortKey; descending: boolean }) => void;
  className?: string;
}): ReactElement {
  const sorted = sort.by === by;
  const Arrow = sort.descending ? ArrowDown : ArrowUp;
  return (
    <TableHead
      className={className}
      aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : 'none'}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSort({ by, descending: sorted ? !sort.descending : by === 'value' })}
      >
        {label}
        {sorted && <Arrow className="size-3.5" />}
      </button>
    </TableHead>
  );
}

type RowActions = {
  onOpenForm: (target: ContractFormTarget) => void;
  onIssue: (contractId: string) => void;
};

type Props = RowActions & {
  items: readonly ContractItem[];
  /** Whatever the filters hide too: an open row lists the client's other contracts. */
  allItems: readonly ContractItem[];
  today: string;
  selected: readonly string[];
  setChecked: Dispatch<SetStateAction<ReadonlySet<string>>>;
  sort: { by: SortKey; descending: boolean };
  onSort: (sort: { by: SortKey; descending: boolean }) => void;
};

export function ContractsTable({
  items,
  allItems,
  today,
  selected,
  setChecked,
  sort,
  onSort,
  ...actions
}: Props): ReactElement {
  const [openId, setOpenId] = useState<string | null>(null);
  const selectable = items.filter(({ contract }) => !contract.issueBlocker);
  const allSelected = selectable.length > 0 && selected.length === selectable.length;

  if (items.length === 0) {
    return (
      <p className="rounded-lg border p-10 text-center text-muted-foreground">
        {t('No contracts match')}
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8 ps-3">
              <Checkbox
                aria-label={t('Select all')}
                disabled={selectable.length === 0}
                checked={allSelected}
                onCheckedChange={() =>
                  setChecked(
                    new Set(allSelected ? [] : selectable.map(({ contract }) => contract.id)),
                  )
                }
              />
            </TableHead>
            <SortableHead label={t('Client')} by="client" sort={sort} onSort={onSort} />
            <SortableHead
              label={t('Term')}
              by="end"
              sort={sort}
              onSort={onSort}
              className={WIDE_ONLY}
            />
            <SortableHead
              label={t('Amount')}
              by="value"
              sort={sort}
              onSort={onSort}
              className="text-end rtl:text-start"
            />
            <TableHead className={cn('text-end rtl:text-start', WIDE_ONLY)}>
              {t('Operations / month')}
            </TableHead>
            <TableHead className={WIDE_ONLY}>{t('Purchase Order')}</TableHead>
            <TableHead className={WIDE_ONLY}>{t('Status')}</TableHead>
            <TableHead className="w-8 p-0 md:w-10" />
            <TableHead className="w-8 p-0 md:w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map(item => {
            const { contract } = item;
            const open = openId === contract.id;
            return (
              <Fragment key={contract.id}>
                <ContractRow
                  item={item}
                  today={today}
                  open={open}
                  onToggle={() => setOpenId(open ? null : contract.id)}
                  checked={selected.includes(contract.id)}
                  onCheck={() =>
                    setChecked(current => {
                      const next = new Set(current);
                      if (!next.delete(contract.id)) {
                        next.add(contract.id);
                      }
                      return next;
                    })
                  }
                  {...actions}
                />
                {open && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={COLUMNS} className="p-0 whitespace-normal">
                      <ContractDetails item={item} allItems={allItems} {...actions} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function ContractRow({
  item,
  today,
  open,
  onToggle,
  checked,
  onCheck,
  onOpenForm,
  onIssue,
}: RowActions & {
  item: ContractItem;
  today: string;
  open: boolean;
  onToggle: () => void;
  checked: boolean;
  onCheck: () => void;
}): ReactElement {
  const { contract, stage } = item;
  const { client, purchaseOrders, issueBlocker } = contract;
  const { name } = client.originalBusiness;
  const Chevron = open ? ChevronDown : ChevronRight;
  const late = stage === 'ended' || item.attention.some(({ kind }) => kind === 'ending');
  return (
    <TableRow
      data-contract={contract.id}
      data-state={checked ? 'selected' : undefined}
      className={cn('cursor-pointer', stage === 'inactive' && 'text-muted-foreground')}
      onClick={event => {
        if (isRowToggleClick(event)) {
          onToggle();
        }
      }}
    >
      <TableCell className="ps-3">
        <Checkbox
          aria-label={t('Select {name}', { name })}
          title={issueBlocker ? BLOCKER_TEXT[issueBlocker] : undefined}
          disabled={!!issueBlocker}
          checked={checked}
          onCheckedChange={onCheck}
        />
      </TableCell>
      <TableCell className="max-w-28 sm:max-w-64">
        <Link
          to={ROUTES.BUSINESSES.DETAIL(client.originalBusiness.id)}
          className="block truncate font-medium hover:underline"
          title={name}
        >
          <bdi>{name}</bdi>
        </Link>
        <span className="text-xs text-muted-foreground">{productAndPlan(contract)}</span>
        <span className={cn('block text-xs text-muted-foreground md:hidden', late && LATE)}>
          {termNote(item, today)}
        </span>
      </TableCell>
      <TableCell className={WIDE_ONLY}>
        <span dir="ltr">
          {day(contract.startDate)} – {day(contract.endDate)}
        </span>
        <span className={cn('block text-xs text-muted-foreground', late && LATE)}>
          {termNote(item, today)}
        </span>
      </TableCell>
      <TableCell className="text-end rtl:text-start">
        <span dir="ltr" className="font-medium">
          {wholeAmount(contract.amount)}
        </span>
        <span className="block text-xs whitespace-normal text-muted-foreground">
          {contract.billingCycle === 'MONTHLY'
            ? t('a month, {amount} a year', {
                amount: `\u2066${wholeAmount(contract.annualValue)}\u2069`,
              })
            : t('a year')}
        </span>
      </TableCell>
      <TableCell
        className={cn('text-end rtl:text-start', WIDE_ONLY)}
        title={BigInt(contract.operationsLimit).toLocaleString('en-US')}
      >
        {BigInt(contract.operationsLimit) > 0n
          ? formatCompactNumber(BigInt(contract.operationsLimit))
          : '–'}
      </TableCell>
      <TableCell className={cn('max-w-40', WIDE_ONLY)} title={purchaseOrders.join('\n')}>
        {/* The last one is the one documents print. */}
        <span className="block truncate">
          <bdi>{purchaseOrders.at(-1) ?? '–'}</bdi>
        </span>
        {purchaseOrders.length > 1 && (
          <span className="text-xs text-muted-foreground">
            {t('{count} earlier', { count: purchaseOrders.length - 1 })}
          </span>
        )}
      </TableCell>
      <TableCell className={WIDE_ONLY}>
        <Status item={item} />
      </TableCell>
      <TableCell className="p-0">
        <ContractMenu contract={contract} onOpenForm={onOpenForm} onIssue={onIssue} />
      </TableCell>
      <TableCell className="p-0">
        <Button
          variant="ghost"
          size="icon"
          className="w-8 md:w-9"
          aria-expanded={open}
          aria-label={t('Details of {name}', { name })}
          onClick={onToggle}
        >
          <Chevron className={cn('size-4', !open && 'rtl:rotate-180')} />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function productAndPlan({ product, plan }: Contract): string {
  return (
    [product && productName(product), plan && standardPlan(plan)].filter(Boolean).join(' · ') ||
    t('No product or plan')
  );
}

function ContractMenu({
  contract,
  onOpenForm,
  onIssue,
}: RowActions & { contract: Contract }): ReactElement {
  const { updateContract, updating } = useUpdateContract();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="w-8 md:w-9"
          aria-label={t('Actions for {name}', { name: contract.client.originalBusiness.name })}
        >
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onOpenForm({ mode: 'edit', contract })}>
          {t('Edit')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onOpenForm({ mode: 'renew', contract })}>
          {t('Renew')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onOpenForm({ mode: 'duplicate', contract })}>
          {t('Duplicate')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!!contract.issueBlocker} onClick={() => onIssue(contract.id)}>
          {t('Issue a document')}
        </DropdownMenuItem>
        {contract.msCloud && (
          <DropdownMenuItem asChild>
            <a href={String(contract.msCloud)} target="_blank" rel="noreferrer">
              MS Cloud
              <ExternalLink className="size-3.5" />
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={updating}
          onClick={() =>
            void updateContract({
              contractId: contract.id,
              input: { isActive: !contract.isActive },
            })
          }
        >
          {contract.isActive ? t('Mark as inactive') : t('Mark as active')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

/** What the row has no room for, and the client's other contracts beside it. */
function ContractDetails({
  item: { contract, attention },
  allItems,
  onOpenForm,
  onIssue,
}: RowActions & { item: ContractItem; allItems: readonly ContractItem[] }): ReactElement {
  const { purchaseOrders } = contract;
  const operations = BigInt(contract.operationsLimit);
  const history = allItems
    .map(item => item.contract)
    .filter(({ client }) => client.id === contract.client.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <div className="grid gap-6 border-s-2 bg-hc-inset p-4 lg:grid-cols-2">
      <div className="space-y-4">
        {attention.length > 0 && (
          <ul className="space-y-1 text-hc-warning">
            {attention.map(entry => (
              <li key={entry.kind}>{attentionLabel(entry).reason}</li>
            ))}
          </ul>
        )}
        <dl className="grid grid-cols-2 gap-3">
          <Fact label={t('Billing Cycle')}>{standardBillingCycle(contract.billingCycle)}</Fact>
          <Fact label={t('Document Type')}>{getDocumentNameFromType(contract.documentType)}</Fact>
          <Fact label={t('Operations / month')}>
            {operations > 0n ? operations.toLocaleString('en-US') : '–'}
          </Fact>
          <Fact label={t('Purchase Orders')}>
            {purchaseOrders.length > 0 ? <bdi>{purchaseOrders.toReversed().join(', ')}</bdi> : '–'}
          </Fact>
          {contract.remarks && (
            <div className="col-span-2">
              <Fact label={t('Remark')}>
                <bdi className="whitespace-pre-wrap">{contract.remarks}</bdi>
              </Fact>
            </div>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onOpenForm({ mode: 'renew', contract })}>
            {t('Renew')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenForm({ mode: 'edit', contract })}
          >
            {t('Edit')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!!contract.issueBlocker}
            onClick={() => onIssue(contract.id)}
          >
            {t('Issue a document')}
          </Button>
        </div>
      </div>
      <section className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold">{t('All contracts of this client')}</h3>
        <ul className="divide-y rounded-md border bg-card">
          {history.map(other => (
            <li
              key={other.id}
              className={cn(
                'flex flex-wrap items-baseline gap-x-3 px-3 py-1.5',
                other.id === contract.id ? 'font-medium' : 'text-muted-foreground',
              )}
            >
              <span dir="ltr">
                {day(other.startDate)} – {day(other.endDate)}
              </span>
              <span className="text-xs">{productAndPlan(other)}</span>
              <span className="ms-auto">
                {t('{amount} a year', { amount: `\u2066${wholeAmount(other.annualValue)}\u2069` })}
              </span>
              <span className="w-16 text-end text-xs">
                {other.isActive ? t('Active') : t('Inactive')}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
