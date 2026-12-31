import { useState, type FormEvent, type ReactElement } from 'react';
import { subDays } from 'date-fns';
import { NetSuiteSkipReason } from '../../../gql/schema-types.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import {
  useImportNetSuiteExpenses,
  type NetSuiteImportResult,
} from '../../../hooks/use-netsuite-expenses.js';
import { t, tc } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

const SKIP_REASONS: Record<NetSuiteSkipReason, string> = {
  [NetSuiteSkipReason.NotApproved]: t('Accounting did not approve the report yet'),
  [NetSuiteSkipReason.NoDate]: t('The line has no date'),
  [NetSuiteSkipReason.UnsupportedCurrency]: t('Accounter does not keep this currency'),
  [NetSuiteSkipReason.NoAmount]: t('The amount is 0'),
  [NetSuiteSkipReason.CompanyPaidOutsideATrip]: t('The company paid it, and it belongs to no trip'),
  [NetSuiteSkipReason.SeveralEmployees]: t('The entry does not say whose expense it is'),
  [NetSuiteSkipReason.NoTraveller]: t('The Travel Record has no employee, or no dates'),
  [NetSuiteSkipReason.InBankAlready]: t('The trip already has the bank or card transaction'),
  [NetSuiteSkipReason.ExcessAlready]: t('It was booked as excess expenses already'),
  [NetSuiteSkipReason.BooksClosed]: t('The books are closed up to a later date'),
  [NetSuiteSkipReason.TripTaxCategoryMissing]: t('Business trips have no tax category yet'),
  [NetSuiteSkipReason.Failed]: t('Something went wrong'),
};

/** Brings in what was entered in NetSuite, and says what was left out and why. Mounted is open. */
export function ImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}): ReactElement {
  const [fromDate, setFromDate] = useState<string>(() =>
    formatTimelessDateString(subDays(new Date(), 90)),
  );
  const [toDate, setToDate] = useState<string>(() => formatTimelessDateString(new Date()));
  const [result, setResult] = useState<NetSuiteImportResult | null>(null);
  const { fetching, importNetSuiteExpenses } = useImportNetSuiteExpenses();

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const answer = await importNetSuiteExpenses({
      fromDate: fromDate as TimelessDateString,
      toDate: toDate as TimelessDateString,
    });
    // also when it stopped in the middle, since the months before it are in
    onImported();
    setResult(answer);
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className={result ? 'sm:max-w-3xl' : undefined}>
        {result ? (
          <ImportResult result={result} onClose={onClose} />
        ) : (
          <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t('Bring expenses from NetSuite')}</DialogTitle>
              <DialogDescription>
                {t(
                  'Travel Records become trips. Approved expense reports, and entries that owe an employee, become approved expenses. What the company paid for a trip becomes a cost of the trip. Doing it again adds only what is new.',
                )}{' '}
                {t(
                  'The class of a flight, the nights of a hotel and the days of a rented car are read from the text of the lines, and nights also from the dates of the trip. Check them on the trip: they decide its tax ceilings.',
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-from">{t('From')}</Label>
                <Input
                  id="import-from"
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={event => setFromDate(event.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="import-to">{t('To')}</Label>
                <Input
                  id="import-to"
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={event => setToDate(event.target.value)}
                  required
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={fetching || !fromDate || !toDate}>
                {fetching && <Spinner />}
                {t('Bring them')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImportResult({
  result,
  onClose,
}: {
  result: NetSuiteImportResult;
  onClose: () => void;
}): ReactElement {
  const facts: Array<[string, number]> = [
    [t('New expenses of employees'), result.expensesCreated],
    [t('New costs of trips'), result.companyCostsCreated],
    [t('New trips'), result.businessTripsCreated],
    [t('New people'), result.employeesCreated],
  ];
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t('What came from NetSuite')}</DialogTitle>
        <DialogDescription>
          {result.skippedLines.length === 0
            ? t('Nothing was left out.')
            : result.skippedLines.length === 1
              ? t('1 line was left out.')
              : t('{count} lines were left out.', { count: result.skippedLines.length })}
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        {facts.map(([label, count]) => (
          <div key={label}>
            <dt className="text-hc-fg-2">{label}</dt>
            <dd className="text-lg font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      {result.skippedLines.length > 0 && (
        <div className="max-h-80 overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('document', 'Record')}</TableHead>
                <TableHead>{t('Line')}</TableHead>
                <TableHead>{t('Why it was left out')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.skippedLines.map(({ id, documentNumber, line, reason, detail }) => (
                <TableRow key={id}>
                  <TableCell>
                    <bdi>{documentNumber ?? id}</bdi>
                  </TableCell>
                  <TableCell>{line}</TableCell>
                  <TableCell className="whitespace-normal">
                    {SKIP_REASONS[reason]}
                    {detail && (
                      <p className="text-xs text-hc-fg-2 rtl:text-right" dir="auto">
                        {serverText(detail)}
                      </p>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <DialogFooter>
        <Button type="button" onClick={onClose}>
          {tc('button', 'Done')}
        </Button>
      </DialogFooter>
    </div>
  );
}
