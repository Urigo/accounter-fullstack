import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, XCircle } from 'lucide-react';
import {
  AnnualAuditTaxPayableBalanceMeaning,
  AnnualAuditTaxPayableLineKind,
  type AnnualAuditTaxPayableRollForwardQuery,
} from '../../../../../gql/graphql.js';
import { useGetFinancialEntities } from '../../../../../hooks/use-get-financial-entities.js';
import { useSetAnnualAuditTaxPayableNote } from '../../../../../hooks/use-set-annual-audit-tax-payable-note.js';
import { useUpdateTaxPayableAccounts } from '../../../../../hooks/use-update-tax-payable-accounts.js';
import { ROUTES } from '../../../../../router/routes.js';
import { MultiSelect } from '../../../../common/inputs/multi-select.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { Input } from '../../../../ui/input.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualAuditTaxPayableRollForward($ownerId: UUID!, $year: Int!) {
    annualAuditTaxPayableRollForward(ownerId: $ownerId, year: $year) {
      id
      year
      accounts {
        id
        name
      }
      openingBalance {
        raw
        formatted
      }
      lines {
        kind
        amount {
          raw
          formatted
        }
        movements {
          id
          charge {
            id
          }
          amount {
            raw
            formatted
          }
          date
          description
          relatedYear
          reason
          expenseAccounts {
            account {
              id
              name
            }
            amount {
              formatted
            }
            addedBack
          }
          note
        }
      }
      closingBalance {
        raw
        formatted
      }
      ledgerClosingBalance {
        formatted
      }
      closingBalanceMeaning
      computedTax {
        formatted
      }
      computedTaxError
      taxForYearDifference {
        raw
        formatted
      }
      checks {
        kind
        passed
        message
      }
      checksPassed
    }
  }
`;

export type TaxPayableRollForwardData =
  AnnualAuditTaxPayableRollForwardQuery['annualAuditTaxPayableRollForward'];
type Line = TaxPayableRollForwardData['lines'][number];
type Movement = Line['movements'][number];

export const LINE_LABELS: Record<AnnualAuditTaxPayableLineKind, string> = {
  [AnnualAuditTaxPayableLineKind.PriorYearBalance]:
    'Prior-year balance paid, with its linkage and interest',
  [AnnualAuditTaxPayableLineKind.Advances]: 'Advances paid for the year',
  [AnnualAuditTaxPayableLineKind.Withholding]: 'Withholding at source credited',
  [AnnualAuditTaxPayableLineKind.TaxForYear]: 'Tax for the year as booked',
  [AnnualAuditTaxPayableLineKind.Other]: 'Other movements',
};

export const BALANCE_MEANINGS: Record<AnnualAuditTaxPayableBalanceMeaning, string> = {
  [AnnualAuditTaxPayableBalanceMeaning.Payable]:
    'Credit balance: still payable to the tax authority',
  [AnnualAuditTaxPayableBalanceMeaning.Refundable]:
    'Debit balance: due back from the tax authority',
  [AnnualAuditTaxPayableBalanceMeaning.Settled]: 'Nil: nothing payable or due back',
};

/** Whether a movement needs the accountant's note for the checks to pass */
export function movementNeedsNote(kind: AnnualAuditTaxPayableLineKind, movement: Movement) {
  return (
    kind === AnnualAuditTaxPayableLineKind.Other ||
    movement.expenseAccounts.some(account => !account.addedBack)
  );
}

function MovementNote({
  ownerId,
  year,
  movement,
  required,
  onSaved,
}: {
  ownerId: string;
  year: number;
  movement: Movement;
  required: boolean;
  onSaved: () => void;
}): ReactElement {
  const [note, setNote] = useState(movement.note ?? '');
  const { fetching, setTaxPayableNote } = useSetAnnualAuditTaxPayableNote();
  useEffect(() => setNote(movement.note ?? ''), [movement.note]);
  const changed = note.trim() !== (movement.note ?? '');

  return (
    <div className="flex items-center gap-2">
      <Input
        value={note}
        onChange={event => setNote(event.target.value)}
        placeholder={required ? 'Explain this movement (required)' : 'Note (optional)'}
        className={`h-8 text-xs ${required && !note.trim() ? 'border-destructive' : ''}`}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={!changed || fetching}
        onClick={async () => {
          const result = await setTaxPayableNote({
            input: { ownerId, year, chargeId: movement.charge.id, note: note.trim() || null },
          });
          if (result) onSaved();
        }}
      >
        Save
      </Button>
    </div>
  );
}

function LineRow({
  line,
  ownerId,
  year,
  onChanged,
}: {
  line: Line;
  ownerId: string;
  year: number;
  onChanged: () => void;
}): ReactElement {
  const needsAttention = line.movements.some(
    movement => movementNeedsNote(line.kind, movement) && !movement.note,
  );
  const [open, setOpen] = useState(needsAttention);

  return (
    <>
      <TableRow>
        <TableCell>
          <button
            type="button"
            className="flex items-center gap-1 text-left disabled:cursor-default"
            disabled={line.movements.length === 0}
            onClick={() => setOpen(current => !current)}
          >
            {line.movements.length > 0 ? (
              open ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )
            ) : (
              <span className="w-4" />
            )}
            {LINE_LABELS[line.kind]}
            <span className="text-xs text-muted-foreground">({line.movements.length})</span>
            {needsAttention && (
              <Badge variant="destructive" className="ml-2">
                To resolve
              </Badge>
            )}
          </button>
        </TableCell>
        <TableCell className="text-right tabular-nums">{line.amount.formatted}</TableCell>
      </TableRow>
      {open && line.movements.length > 0 && (
        <TableRow>
          <TableCell colSpan={2} className="bg-muted/40">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Charge</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Why here</TableHead>
                  <TableHead className="w-80">Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {line.movements.map(movement => {
                  const required = movementNeedsNote(line.kind, movement);
                  return (
                    <TableRow key={movement.id}>
                      <TableCell className="whitespace-nowrap">{movement.date}</TableCell>
                      <TableCell>
                        <a
                          href={ROUTES.CHARGES.DETAIL(movement.charge.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {movement.description || 'Open charge'}
                        </a>
                        {movement.relatedYear != null && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({movement.relatedYear})
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {movement.amount.formatted}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {movement.reason}
                        {movement.expenseAccounts.map(account => (
                          <div
                            key={account.account.id}
                            className={account.addedBack ? '' : 'text-destructive'}
                          >
                            {account.account.name}: {account.amount.formatted}
                            {account.addedBack ? ' (added back)' : ' (not added back)'}
                          </div>
                        ))}
                      </TableCell>
                      <TableCell>
                        <MovementNote
                          ownerId={ownerId}
                          year={year}
                          movement={movement}
                          required={required}
                          onSaved={onChanged}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function TaxPayableAccountsEditor({
  ownerId,
  accounts,
  onSaved,
}: {
  ownerId: string;
  accounts: TaxPayableRollForwardData['accounts'];
  onSaved: () => void;
}): ReactElement {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(accounts.map(account => account.id));
  const { selectableFinancialEntities, fetching: fetchingEntities } = useGetFinancialEntities({
    pause: !editing,
  });
  const { fetching, updateTaxPayableAccounts } = useUpdateTaxPayableAccounts();

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Tax payable accounts:</span>
        {accounts.map(account => (
          <Badge key={account.id} variant="secondary">
            {account.name}
          </Badge>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Tax payable accounts:</span>
      <div className="min-w-80">
        <MultiSelect
          options={selectableFinancialEntities}
          defaultValue={selected}
          onValueChange={setSelected}
          placeholder={fetchingEntities ? 'Loading...' : 'The tax authority alone'}
          maxCount={4}
        />
      </div>
      <Button
        size="sm"
        disabled={fetching}
        onClick={async () => {
          const result = await updateTaxPayableAccounts({ ownerId, accountIds: selected });
          if (result) {
            setEditing(false);
            onSaved();
          }
        }}
      >
        Save
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      <span className="text-xs text-muted-foreground">
        Leave empty for the tax authority alone. Saved in the admin context.
      </span>
    </div>
  );
}

export function TaxPayableRollForward({
  data,
  ownerId,
  year,
  onChanged,
}: {
  data: TaxPayableRollForwardData;
  ownerId: string;
  year: number;
  onChanged: () => void;
}): ReactElement {
  const taxLine = useMemo(
    () => data.lines.find(line => line.kind === AnnualAuditTaxPayableLineKind.TaxForYear),
    [data.lines],
  );

  return (
    <div className="space-y-3">
      <TaxPayableAccountsEditor ownerId={ownerId} accounts={data.accounts} onSaved={onChanged} />

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tax payable {year}</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Opening balance (end of {year - 1})</TableCell>
            <TableCell className="text-right tabular-nums">
              {data.openingBalance.formatted}
            </TableCell>
          </TableRow>
          {data.lines.map(line => (
            <LineRow
              key={line.kind}
              line={line}
              ownerId={ownerId}
              year={year}
              onChanged={onChanged}
            />
          ))}
          <TableRow className="font-semibold">
            <TableCell>
              Closing balance (end of {year})
              <div className="text-xs font-normal text-muted-foreground">
                {BALANCE_MEANINGS[data.closingBalanceMeaning]}
              </div>
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {data.closingBalance.formatted}
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="text-muted-foreground">Ledger balance of the accounts</TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">
              {data.ledgerClosingBalance.formatted}
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="text-muted-foreground">Tax computed in the tax report</TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">
              {data.computedTax?.formatted ?? '—'}
            </TableCell>
          </TableRow>
          {data.taxForYearDifference && data.taxForYearDifference.raw !== 0 && (
            <TableRow>
              <TableCell className="text-destructive">
                Difference: tax booked ({taxLine?.amount.formatted}) less tax computed
              </TableCell>
              <TableCell className="text-right tabular-nums text-destructive">
                {data.taxForYearDifference.formatted}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {data.computedTaxError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>The tax for {year} could not be computed</AlertTitle>
          <AlertDescription>{data.computedTaxError}</AlertDescription>
        </Alert>
      )}

      <ul className="space-y-1 text-sm">
        {data.checks.map(check => (
          <li key={check.kind} className="flex items-start gap-2">
            {check.passed ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{check.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
