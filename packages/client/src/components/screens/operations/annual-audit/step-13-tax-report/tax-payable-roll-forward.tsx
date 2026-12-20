import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, XCircle } from 'lucide-react';
import {
  AnnualAuditTaxPayableAccountsSource,
  AnnualAuditTaxPayableBalanceMeaning,
  AnnualAuditTaxPayableLineKind,
  type AnnualAuditTaxPayableRollForwardQuery,
} from '../../../../../gql/graphql.js';
import { useGetFinancialEntities } from '../../../../../hooks/use-get-financial-entities.js';
import { useSetAnnualAuditTaxPayableAdvancePeriod } from '../../../../../hooks/use-set-annual-audit-tax-payable-advance-period.js';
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
      accountsSource
      sortCode
      missingAccounts {
        id
        name
      }
      outsideLineAccounts {
        id
        name
      }
      openingBalance {
        raw
        formatted
      }
      lines {
        id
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
          advancePeriod
          advancePeriodDeduced
          advancePeriodNeedsConfirmation
          expenseAccounts {
            id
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
      advancesForYear {
        id
        amount {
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
          advancePeriod
          advancePeriodDeduced
          advancePeriodNeedsConfirmation
          expenseAccounts {
            id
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
        id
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
  [AnnualAuditTaxPayableLineKind.Advances]: 'Advances paid in the year',
  [AnnualAuditTaxPayableLineKind.Withholding]: 'Withholding at source credited',
  [AnnualAuditTaxPayableLineKind.ForeignWithholding]: 'Foreign tax withheld (a foreign tax credit)',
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

/** The advance month of a movement, with a confirmation for a proposed one */
function AdvancePeriod({
  ownerId,
  movement,
  onSaved,
}: {
  ownerId: string;
  movement: Movement;
  onSaved: () => void;
}): ReactElement | null {
  const { fetching, setAdvancePeriod } = useSetAnnualAuditTaxPayableAdvancePeriod();
  if (!movement.advancePeriod) return null;
  const paymentYear = Number(movement.date.slice(0, 4));
  const save = async (period: string) => {
    const result = await setAdvancePeriod({
      input: { ownerId, paymentYear, chargeId: movement.charge.id, period },
    });
    if (result) onSaved();
  };
  return (
    <div className="font-medium text-foreground">
      Advance for {movement.advancePeriod}
      {movement.advancePeriodNeedsConfirmation ? (
        <div className="mt-1 flex flex-wrap items-center gap-1 font-normal">
          <span className="text-destructive">Proposed: confirm the month</span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            disabled={fetching}
            onClick={() => save(movement.advancePeriod!)}
          >
            {movement.advancePeriod}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            disabled={fetching}
            onClick={() => save(movement.date.slice(0, 7))}
          >
            {movement.date.slice(0, 7)}
          </Button>
        </div>
      ) : (
        movement.advancePeriodDeduced && ' (from the payment date)'
      )}
    </div>
  );
}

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
                        <AdvancePeriod ownerId={ownerId} movement={movement} onSaved={onChanged} />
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
  accountsSource,
  sortCode,
  onSaved,
}: {
  ownerId: string;
  accounts: TaxPayableRollForwardData['accounts'];
  accountsSource: AnnualAuditTaxPayableAccountsSource;
  sortCode: number | null | undefined;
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
        <span className="text-xs text-muted-foreground">
          {accountsSource === AnnualAuditTaxPayableAccountsSource.SortCode
            ? `every account on sort code ${sortCode ?? '—'}, the tax authority's`
            : 'set in the admin context'}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Change
        </Button>
        {accountsSource === AnnualAuditTaxPayableAccountsSource.AdminContext && (
          <Button
            variant="ghost"
            size="sm"
            disabled={fetching}
            onClick={async () => {
              const result = await updateTaxPayableAccounts({ ownerId, accountIds: [] });
              if (result) onSaved();
            }}
          >
            Use the sort code
          </Button>
        )}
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
          placeholder={
            fetchingEntities ? 'Loading...' : "Every account on the tax authority's sort code"
          }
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
        Leave empty for every account on the tax authority&apos;s sort code. Saved in the admin
        context.
      </span>
    </div>
  );
}

function AdvancesForYear({
  data,
  year,
  ownerId,
  onChanged,
}: {
  data: TaxPayableRollForwardData['advancesForYear'];
  year: number;
  ownerId: string;
  onChanged: () => void;
}): ReactElement {
  const [open, setOpen] = useState(() =>
    data.movements.some(movement => movement.advancePeriodNeedsConfirmation),
  );
  return (
    <div className="text-sm">
      <button
        type="button"
        className="flex items-center gap-1"
        onClick={() => setOpen(current => !current)}
      >
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        Advances for {year} (for form 1214):{' '}
        <span className="tabular-nums">{data.amount.formatted}</span>
        <span className="text-xs text-muted-foreground">
          ({data.movements.length} payments, February {year} to January {year + 1})
        </span>
      </button>
      {open && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>For</TableHead>
              <TableHead>Paid on</TableHead>
              <TableHead>Charge</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.movements.map(movement => (
              <TableRow key={movement.id}>
                <TableCell>
                  <AdvancePeriod ownerId={ownerId} movement={movement} onSaved={onChanged} />
                </TableCell>
                <TableCell>{movement.date}</TableCell>
                <TableCell>
                  <a
                    href={ROUTES.CHARGES.DETAIL(movement.charge.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {movement.description || 'Open charge'}
                  </a>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {movement.amount.formatted}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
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
      <TaxPayableAccountsEditor
        ownerId={ownerId}
        accounts={data.accounts}
        accountsSource={data.accountsSource}
        sortCode={data.sortCode}
        onSaved={onChanged}
      />

      {(data.missingAccounts.length > 0 || data.outsideLineAccounts.length > 0) && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>The tax payable accounts are not the balance-sheet line</AlertTitle>
          <AlertDescription>
            {data.missingAccounts.length > 0 && (
              <div>
                On sort code {data.sortCode} with a balance, but not counted:{' '}
                {data.missingAccounts.map(account => account.name).join(', ')}
              </div>
            )}
            {data.outsideLineAccounts.length > 0 && (
              <div>
                Counted, but not on sort code {data.sortCode}:{' '}
                {data.outsideLineAccounts.map(account => account.name).join(', ')}
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}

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
            <TableCell className="text-muted-foreground">
              Ledger balance of{' '}
              {data.sortCode == null ? 'the accounts' : `sort code ${data.sortCode}`}
            </TableCell>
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

      <AdvancesForYear
        data={data.advancesForYear}
        year={year}
        ownerId={ownerId}
        onChanged={onChanged}
      />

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
