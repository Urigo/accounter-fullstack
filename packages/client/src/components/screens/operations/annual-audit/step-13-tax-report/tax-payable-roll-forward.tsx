import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, XCircle } from 'lucide-react';
import { useGetFinancialEntities } from '../../../../../hooks/use-get-financial-entities.js';
import { useSetAnnualAuditTaxPayableNote } from '../../../../../hooks/use-set-annual-audit-tax-payable-note.js';
import { useUpdateTaxPayableAccounts } from '../../../../../hooks/use-update-tax-payable-accounts.js';
import { t } from '../../../../../i18n/index.js';
import { serverText } from '../../../../../i18n/server-text.js';
import type { Step13TaxReportQuery$data } from '../../../../../relay/__generated__/Step13TaxReportQuery.graphql.js';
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

export type TaxPayableRollForwardData =
  Step13TaxReportQuery$data['annualAuditTaxPayableRollForward'];
type Line = TaxPayableRollForwardData['lines'][number];
type Movement = Line['movements'][number];

/** The label of a line of the roll-forward, by its kind */
export function lineLabel(kind: string): string {
  switch (kind) {
    case 'PRIOR_YEAR_BALANCE':
      return t('Prior-year balance paid, with its linkage and interest');
    case 'ADVANCES':
      return t('Advances paid in the year');
    case 'WITHHOLDING':
      return t('Withholding at source credited');
    case 'TAX_FOR_YEAR':
      return t('Tax for the year as booked');
    default:
      return t('Other movements');
  }
}

/** What a closing balance means, by its meaning */
export function balanceMeaning(meaning: string): string {
  switch (meaning) {
    case 'PAYABLE':
      return t('Credit balance: still payable to the tax authority');
    case 'REFUNDABLE':
      return t('Debit balance: due back from the tax authority');
    default:
      return t('Nil: nothing payable or due back');
  }
}

/** Whether a movement needs the accountant's note for the checks to pass */
export function movementNeedsNote(kind: string, movement: Movement): boolean {
  return kind === 'OTHER' || movement.expenseAccounts.some(account => !account.addedBack);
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
        placeholder={required ? t('Explain this movement (required)') : t('Note (optional)')}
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
        {t('Save')}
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
            className="flex items-center gap-1 text-start disabled:cursor-default"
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
            {lineLabel(line.kind)}
            <span className="text-xs text-muted-foreground">({line.movements.length})</span>
            {needsAttention && (
              <Badge variant="destructive" className="ms-2">
                {t('To resolve')}
              </Badge>
            )}
          </button>
        </TableCell>
        <TableCell className="text-end tabular-nums">{line.amount.formatted}</TableCell>
      </TableRow>
      {open && line.movements.length > 0 && (
        <TableRow>
          <TableCell colSpan={2} className="bg-muted/40">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Date')}</TableHead>
                  <TableHead>{t('Charge')}</TableHead>
                  <TableHead className="text-end">{t('Amount')}</TableHead>
                  <TableHead>{t('Why here')}</TableHead>
                  <TableHead className="w-80">{t('Note')}</TableHead>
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
                          {movement.description || t('Open charge')}
                        </a>
                        {movement.relatedYear != null && (
                          <span className="ms-1 text-xs text-muted-foreground">
                            ({movement.relatedYear})
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {movement.amount.formatted}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {movement.advancePeriod && (
                          <div className="font-medium text-foreground">
                            {movement.advancePeriodDeduced
                              ? t('Advance for {period} (from the payment date)', {
                                  period: movement.advancePeriod,
                                })
                              : t('Advance for {period}', { period: movement.advancePeriod })}
                          </div>
                        )}
                        {serverText(movement.reason)}
                        {movement.expenseAccounts.map(account => (
                          <div
                            key={account.account.id}
                            className={account.addedBack ? '' : 'text-destructive'}
                          >
                            {account.addedBack
                              ? t('{account}: {amount} (added back)', {
                                  account: account.account.name,
                                  amount: account.amount.formatted,
                                })
                              : t('{account}: {amount} (not added back)', {
                                  account: account.account.name,
                                  amount: account.amount.formatted,
                                })}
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
  accountsSource: string;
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
        <span className="text-muted-foreground">{t('Tax payable accounts:')}</span>
        {accounts.map(account => (
          <Badge key={account.id} variant="secondary">
            {account.name}
          </Badge>
        ))}
        <span className="text-xs text-muted-foreground">
          {accountsSource === 'SORT_CODE'
            ? t("every account on sort code {sortCode}, the tax authority's", {
                sortCode: sortCode ?? '—',
              })
            : t('set in the admin context')}
        </span>
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          {t('Change')}
        </Button>
        {accountsSource === 'ADMIN_CONTEXT' && (
          <Button
            variant="ghost"
            size="sm"
            disabled={fetching}
            onClick={async () => {
              const result = await updateTaxPayableAccounts({ ownerId, accountIds: [] });
              if (result) onSaved();
            }}
          >
            {t('Use the sort code')}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">{t('Tax payable accounts:')}</span>
      <div className="min-w-80">
        <MultiSelect
          options={selectableFinancialEntities}
          defaultValue={selected}
          onValueChange={setSelected}
          placeholder={
            fetchingEntities ? t('Loading...') : t("Every account on the tax authority's sort code")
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
        {t('Save')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
        {t('Cancel')}
      </Button>
      <span className="text-xs text-muted-foreground">
        {t(
          "Leave empty for every account on the tax authority's sort code. Saved in the admin context.",
        )}
      </span>
    </div>
  );
}

function AdvancesForYear({
  data,
  year,
}: {
  data: TaxPayableRollForwardData['advancesForYear'];
  year: number;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-sm">
      <button
        type="button"
        className="flex items-center gap-1"
        onClick={() => setOpen(current => !current)}
      >
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        {t('Advances for {year} (for form 1214):', { year })}{' '}
        <span className="tabular-nums">{data.amount.formatted}</span>
        <span className="text-xs text-muted-foreground">
          {t('({count} payments, February {year} to January {nextYear})', {
            count: data.movements.length,
            year,
            nextYear: year + 1,
          })}
        </span>
      </button>
      {open && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('For')}</TableHead>
              <TableHead>{t('Paid on')}</TableHead>
              <TableHead>{t('Charge')}</TableHead>
              <TableHead className="text-end">{t('Amount')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.movements.map(movement => (
              <TableRow key={movement.id}>
                <TableCell>
                  {movement.advancePeriod}
                  {movement.advancePeriodDeduced && (
                    <span className="ms-1 text-xs text-muted-foreground">
                      {t('(from the date)')}
                    </span>
                  )}
                </TableCell>
                <TableCell>{movement.date}</TableCell>
                <TableCell>
                  <a
                    href={ROUTES.CHARGES.DETAIL(movement.charge.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {movement.description || t('Open charge')}
                  </a>
                </TableCell>
                <TableCell className="text-end tabular-nums">{movement.amount.formatted}</TableCell>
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
    () => data.lines.find(line => line.kind === 'TAX_FOR_YEAR'),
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
          <AlertTitle>{t('The tax payable accounts are not the balance-sheet line')}</AlertTitle>
          <AlertDescription>
            {data.missingAccounts.length > 0 && (
              <div>
                {t('On sort code {sortCode} with a balance, but not counted: {accounts}', {
                  sortCode: data.sortCode ?? '—',
                  accounts: data.missingAccounts.map(account => account.name).join(', '),
                })}
              </div>
            )}
            {data.outsideLineAccounts.length > 0 && (
              <div>
                {t('Counted, but not on sort code {sortCode}: {accounts}', {
                  sortCode: data.sortCode ?? '—',
                  accounts: data.outsideLineAccounts.map(account => account.name).join(', '),
                })}
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Tax payable {year}', { year })}</TableHead>
            <TableHead className="text-end">{t('Amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>{t('Opening balance (end of {year})', { year: year - 1 })}</TableCell>
            <TableCell className="text-end tabular-nums">{data.openingBalance.formatted}</TableCell>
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
              {t('Closing balance (end of {year})', { year })}
              <div className="text-xs font-normal text-muted-foreground">
                {balanceMeaning(data.closingBalanceMeaning)}
              </div>
            </TableCell>
            <TableCell className="text-end tabular-nums">{data.closingBalance.formatted}</TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="text-muted-foreground">
              {data.sortCode == null
                ? t('Ledger balance of the accounts')
                : t('Ledger balance of sort code {sortCode}', { sortCode: data.sortCode })}
            </TableCell>
            <TableCell className="text-end tabular-nums text-muted-foreground">
              {data.ledgerClosingBalance.formatted}
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell className="text-muted-foreground">
              {t('Tax computed in the tax report')}
            </TableCell>
            <TableCell className="text-end tabular-nums text-muted-foreground">
              {data.computedTax?.formatted ?? '—'}
            </TableCell>
          </TableRow>
          {data.taxForYearDifference && data.taxForYearDifference.raw !== 0 && (
            <TableRow>
              <TableCell className="text-destructive">
                {t('Difference: tax booked ({amount}) less tax computed', {
                  amount: taxLine?.amount.formatted ?? '—',
                })}
              </TableCell>
              <TableCell className="text-end tabular-nums text-destructive">
                {data.taxForYearDifference.formatted}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <AdvancesForYear data={data.advancesForYear} year={year} />

      {data.computedTaxError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{t('The tax for {year} could not be computed', { year })}</AlertTitle>
          <AlertDescription>{serverText(data.computedTaxError)}</AlertDescription>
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
            <span>{serverText(check.message)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
