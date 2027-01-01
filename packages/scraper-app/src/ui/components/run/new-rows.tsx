import { useState, type ReactElement } from 'react';
import type { InsertedTransactionSummary } from '../../../shared/ws-protocol.js';
import { formatAmount, formatBankDate, joinWords, plural } from '../../lib/format.js';
import { newRowsOf, ROW_KINDS } from '../../lib/rows.js';
import type { TaskState } from '../../lib/ws.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../accounter.js';
import { Count, SectionHead } from '../honeycomb.js';
import { TextButton } from '../text-link.js';
import { ChargeLink } from './charge-link.js';
import { useFirst } from './show-more.js';

const nothing = <span className="text-hc-fg-3">—</span>;

function RowsTable({
  rows,
  businessNames,
  label,
}: {
  rows: readonly InsertedTransactionSummary[];
  /** By vault id, when the rows went to more than one business. */
  businessNames: ReadonlyMap<string, string> | null;
  label: string;
}): ReactElement {
  const { shown, more } = useFirst(rows, 10);
  const withKind = rows.some(row => row.txnType);
  return (
    <>
      <div className="overflow-hidden rounded-hc-md border border-hc-line-subtle">
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Description</TableHead>
              {withKind && <TableHead>Kind</TableHead>}
              <TableHead>Account</TableHead>
              {businessNames && <TableHead>Business</TableHead>}
              <TableHead className="text-end">Amount</TableHead>
              <TableHead>
                <span className="sr-only">Charge</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map(row => (
              <TableRow key={row.id}>
                <TableCell className="whitespace-nowrap tabular-nums text-hc-fg-2">
                  {row.date ? formatBankDate(row.date) : nothing}
                </TableCell>
                <TableCell className="min-w-48 font-medium">
                  <bdi>{row.description ?? nothing}</bdi>
                </TableCell>
                {withKind && (
                  <TableCell className="whitespace-nowrap text-hc-fg-2">
                    {row.txnType ? ROW_KINDS[row.txnType] : nothing}
                  </TableCell>
                )}
                <TableCell className="hc-code whitespace-nowrap text-hc-fg-2">
                  {row.accountId ?? row.account ?? nothing}
                </TableCell>
                {businessNames && (
                  <TableCell className="text-hc-fg-2">
                    {businessNames.get(row.businessId ?? '') ?? nothing}
                  </TableCell>
                )}
                <TableCell className="whitespace-nowrap text-end tabular-nums">
                  {row.amount ? formatAmount(row.amount) : nothing}
                </TableCell>
                <TableCell className="text-end">
                  <ChargeLink chargeId={row.chargeId} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {more && <div className="mt-2">{more}</div>}
    </>
  );
}

/** What a source brought in: its new transactions, then what it stored that is no transaction. */
export function NewRowsSection({ state }: { state: TaskState }): ReactElement | null {
  const [showOthers, setShowOthers] = useState(false);
  const { transactions, securities, cardTotals } = newRowsOf(state);
  const others = [...cardTotals, ...securities];
  if (transactions.length + others.length === 0) return null;

  const businessNames =
    (state.businesses?.length ?? 0) > 1
      ? new Map(state.businesses!.map(({ id, name }) => [id, name]))
      : null;

  return (
    <section aria-label="New transactions">
      {transactions.length > 0 && (
        <>
          <SectionHead title="New transactions" level={3}>
            <Count>{transactions.length}</Count>
          </SectionHead>
          <div className="mt-3">
            <RowsTable rows={transactions} businessNames={businessNames} label="New transactions" />
          </div>
        </>
      )}
      {others.length > 0 && (
        <div className="mt-3 text-sm text-hc-fg-2">
          <p>
            Also stored, but not as transactions:{' '}
            {joinWords([
              ...(cardTotals.length > 0
                ? [
                    plural(
                      cardTotals.length,
                      'total line from the card company',
                      'total lines from the card company',
                    ),
                  ]
                : []),
              ...(securities.length > 0
                ? [plural(securities.length, 'security', 'securities')]
                : []),
            ])}
            .{' '}
            <TextButton aria-expanded={showOthers} onClick={() => setShowOthers(s => !s)}>
              {showOthers ? 'Hide' : 'Show'}
            </TextButton>
          </p>
          {showOthers && (
            <div className="mt-3">
              <RowsTable rows={others} businessNames={businessNames} label="Not transactions" />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
