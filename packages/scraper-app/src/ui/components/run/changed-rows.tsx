import { useState, type ReactElement } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import type { ChangedTransaction, RestatementKind } from '../../../shared/ws-protocol.js';
import { describeValueDateRestatement, swiftStatusChange } from '../../lib/change-kinds.js';
import { formatBankDate, shortId } from '../../lib/format.js';
import { fieldLabel, fieldValue, groupChangedRows, type ChangeGroup } from '../../lib/rows.js';
import {
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Table,
  TableBody,
  TableCell,
  TableRow,
} from '../accounter.js';
import { Banner, Count, SectionHead, Status } from '../honeycomb.js';
import { ChargeLink } from './charge-link.js';
import { useFirst } from './show-more.js';

/** `old → new`, with a word for a value that was not there. */
export function Change({ from, to }: { from: string | null; to: string | null }): ReactElement {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <span className="text-hc-fg-3">
        {from === null ? 'nothing' : <bdi className="line-through">{from}</bdi>}
      </span>
      <ArrowRight className="size-3.5 shrink-0 text-hc-fg-3" aria-label="is now" />
      <span className="font-medium text-hc-fg">{to === null ? 'nothing' : <bdi>{to}</bdi>}</span>
    </span>
  );
}

/** Each changed field of a row, by name; or each changed date of a security's price history. */
export function ChangedFields({
  fields,
  kind = 'transactions',
}: {
  fields: ChangedTransaction['changedFields'];
  kind?: RestatementKind;
}): ReactElement {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {fields.map(({ field, oldValue, newValue }) => (
        <div key={field} className="contents">
          <dt className="text-hc-fg-2">
            {kind === 'security-prices' ? formatBankDate(field) : fieldLabel(field)}
          </dt>
          <dd className="min-w-0 wrap-anywhere tabular-nums">
            <Change from={fieldValue(field, oldValue)} to={fieldValue(field, newValue)} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RowName({ row }: { row: ChangedTransaction }): ReactElement {
  return (
    <span className="inline-flex items-center gap-3">
      {row.accountId && <span className="hc-code text-hc-fg-2">{row.accountId}</span>}
      <span className="hc-code text-hc-fg-3" title={`Row ${row.id}`}>
        {shortId(row.id)}
      </span>
      <ChargeLink chargeId={row.chargeId} />
    </span>
  );
}

function ChangedRow({ row }: { row: ChangedTransaction }): ReactElement {
  const status = swiftStatusChange(row);
  const fields = status
    ? row.changedFields.filter(({ field }) => !field.startsWith('swift_status_'))
    : row.changedFields;
  return (
    <TableRow>
      <TableCell className="space-y-1 align-top">
        {status && (
          <Status tone={status.cancelled ? 'danger' : status.done ? 'success' : 'warning'}>
            <Change from={status.from} to={status.to} />
          </Status>
        )}
        {fields.length > 0 && <ChangedFields fields={fields} />}
      </TableCell>
      <TableCell className="w-px whitespace-nowrap text-end align-top">
        <RowName row={row} />
      </TableCell>
    </TableRow>
  );
}

function ChangedGroup({ group }: { group: ChangeGroup }): ReactElement {
  const [open, setOpen] = useState(false);
  const { shown, more } = useFirst(group.rows, 5);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="hc-focus flex w-full cursor-pointer items-center gap-2 rounded-hc-sm px-2 py-1.5 text-start text-sm hover:bg-hc-hover">
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 shrink-0 text-hc-fg-3 transition-transform', !open && '-rotate-90')}
        />
        <span className="min-w-0 flex-1 truncate font-medium" title={group.title}>
          {group.title}
        </span>
        <Count>{group.rows.length}</Count>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 mb-3 overflow-hidden rounded-hc-md border border-hc-line-subtle">
          <Table aria-label={group.title}>
            <TableBody>
              {shown.map(row => (
                <ChangedRow key={row.id} row={row} />
              ))}
            </TableBody>
          </Table>
        </div>
        {more && <div className="mb-3">{more}</div>}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The stored rows the bank sent again with other values. A value date that reaches a ledger comes
 * first and in full; the rest are folded by what changed, since there can be hundreds.
 */
export function ChangedRowsSection({
  rows,
}: {
  rows: readonly ChangedTransaction[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  const { attention, groups } = groupChangedRows(rows);
  return (
    <section aria-label="Changed by the bank" className="space-y-3">
      <SectionHead title="Changed by the bank" level={3}>
        <Count>{rows.length}</Count>
      </SectionHead>
      {attention.length > 0 && (
        <Banner
          tone="danger"
          label="Value dates restated after the ledger"
          title={
            attention.length === 1
              ? 'A value date changed after its ledger was made'
              : `${attention.length} value dates changed after their ledger was made`
          }
        >
          <ul className="mt-1 space-y-1.5">
            {attention.map(row => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3">
                {describeValueDateRestatement(row)}
                <RowName row={row} />
              </li>
            ))}
          </ul>
        </Banner>
      )}
      {groups.length > 0 && (
        <div className="space-y-0.5">
          {groups.map(group => (
            <ChangedGroup key={group.key} group={group} />
          ))}
        </div>
      )}
    </section>
  );
}
