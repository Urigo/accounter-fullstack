import { useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { taxCodeOptions, type TaxCode } from '../../netsuite/netsuite-settings/settings-model.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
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

/** What the bookkeeper does with several expenses at once asks for one more thing: a date, a code. */

function BatchDialog({
  title,
  description,
  submitLabel,
  canSubmit = true,
  busy,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  canSubmit?: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}): ReactElement {
  function submit(event: FormEvent): void {
    event.preventDefault();
    if (canSubmit) {
      onSubmit();
    }
  }
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!canSubmit || busy}>
              {busy && <Spinner />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const today = () => formatTimelessDateString(new Date());

export function MarkPaidDialog({
  summary,
  busy,
  onClose,
  onSubmit,
}: {
  /** What is marked: `3 expenses, €120.00` */
  summary: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (paidAt: TimelessDateString) => void;
}): ReactElement {
  const [date, setDate] = useState<string>(today);
  return (
    <BatchDialog
      title={t('Mark as paid back')}
      description={t(
        'Expenses paid back with a bank transfer or with a salary that Accounter knows are marked by themselves. Use this for any other payment.',
      )}
      submitLabel={t('Mark as paid back')}
      canSubmit={!!date && date <= today()}
      busy={busy}
      onClose={onClose}
      onSubmit={() => onSubmit(date as TimelessDateString)}
    >
      <p className="text-sm">
        <bdi>{summary}</bdi>
      </p>
      <div className="flex flex-col gap-1">
        <Label htmlFor="paid-on">{t('Payment date')}</Label>
        <Input
          id="paid-on"
          type="date"
          value={date}
          max={today()}
          onChange={event => setDate(event.target.value)}
          className="w-44"
        />
      </div>
    </BatchDialog>
  );
}

export function SendToNetSuiteDialog({
  summary,
  asJournal,
  settingsMissing,
  busy,
  onClose,
  onSubmit,
}: {
  summary: string;
  /** Whether they become journal entries, and not expense reports */
  asJournal: boolean;
  /** Whether something in the NetSuite settings still has to be chosen */
  settingsMissing: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (date: TimelessDateString | null) => void;
}): ReactElement {
  const [date, setDate] = useState<string>('');
  return (
    <BatchDialog
      title={t('Send to NetSuite')}
      description={
        asJournal
          ? t(
              'Each employee gets one journal entry for each trip, and one for what they bought for the office.',
            )
          : t(
              'Each employee gets one expense report for each trip, and one for what they bought for the office.',
            )
      }
      submitLabel={t('Send to NetSuite')}
      busy={busy}
      onClose={onClose}
      onSubmit={() => onSubmit((date || null) as TimelessDateString | null)}
    >
      <p className="text-sm">
        <bdi>{summary}</bdi>
      </p>
      {settingsMissing && (
        <Alert className="border-amber-300 bg-amber-50">
          <TriangleAlert className="size-4" />
          <AlertDescription>
            {t('The NetSuite settings are not finished, so NetSuite may not take them.')}{' '}
            <Link to={ROUTES.NETSUITE.SETTINGS} className="text-blue-700 underline">
              {t('Open the NetSuite settings')}
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="document-date">{t('Date in NetSuite')}</Label>
        <Input
          id="document-date"
          type="date"
          value={date}
          onChange={event => setDate(event.target.value)}
          className="w-44"
        />
        <p className="text-sm text-hc-fg-2">
          {t('Leave empty to use the day of the last expense in each.')}
        </p>
      </div>
    </BatchDialog>
  );
}

export function TaxCodeDialog({
  summary,
  taxCodes,
  subsidiaryId,
  current,
  busy,
  onClose,
  onSubmit,
}: {
  summary: string;
  taxCodes: readonly TaxCode[];
  subsidiaryId: string | null;
  /** The code chosen for the expense, when there is one expense */
  current: string | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (taxCodeId: string | null) => void;
}): ReactElement {
  const [taxCodeId, setTaxCodeId] = useState<string | null>(current);
  return (
    <BatchDialog
      title={t('Tax code in NetSuite')}
      description={t('Without a choice here, NetSuite gets the tax code of the expense type.')}
      submitLabel={t('Save')}
      busy={busy}
      onClose={onClose}
      onSubmit={() => onSubmit(taxCodeId)}
    >
      <p className="text-sm">
        <bdi>{summary}</bdi>
      </p>
      <ComboBox
        label={t('Tax code')}
        data={taxCodeOptions(taxCodes, { subsidiaryId, keepId: current })}
        value={taxCodeId}
        onChange={setTaxCodeId}
        placeholder={t('The one of the expense type')}
        clearable
        clearLabel={t('The one of the expense type')}
      />
    </BatchDialog>
  );
}

/** Whose expense the bookkeeper is about to write. */
export function ChooseEmployeeDialog({
  employees,
  onClose,
  onChosen,
}: {
  employees: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  onClose: () => void;
  onChosen: (employeeId: string) => void;
}): ReactElement {
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  return (
    <BatchDialog
      title={t('Add an expense of an employee')}
      description={t('For someone who does not enter their expenses in Accounter.')}
      submitLabel={t('Continue')}
      canSubmit={!!employeeId}
      busy={false}
      onClose={onClose}
      onSubmit={() => employeeId && onChosen(employeeId)}
    >
      <ComboBox
        label={t('Employee')}
        data={employees.map(({ id, name }) => ({ value: id, label: name }))}
        value={employeeId}
        onChange={setEmployeeId}
        placeholder={t('Choose the employee')}
      />
    </BatchDialog>
  );
}
