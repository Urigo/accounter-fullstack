import { useState, type FormEvent, type ReactElement } from 'react';
import { FileDown, ShieldCheck } from 'lucide-react';
import { useQuery } from 'urql';
import {
  MyPayrollDocument,
  PayrollFormKind,
  PayrollMonthInputsStatus,
  type MyPayrollQuery,
} from '../../../gql/graphql.js';
import { formatMonth, formatNumber, parseOptionalNumber } from '../../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../../hooks/use-download-payroll-form.js';
import {
  useGiveMyPayslipConsent,
  useSubmitMyMonthInputs,
} from '../../../hooks/use-payroll-self-service.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { t } from '../../../i18n/index.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Textarea } from '../../ui/textarea.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayslipList } from '../payslip-list.js';
import { YearStepper } from '../period-pickers.js';
import { InputsStatusBadge } from '../status-badges.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query MyPayroll {
    myPayroll {
      openMonth
      worker {
        id
        name
        email
        startDate
        payslipConsent {
          consentedAt
          method
        }
      }
      payslips {
        id
        month
        gross
        net
        employerCost
        incomeTax
        warnings
        ...PayrollPayslipFields
      }
      monthInputs {
        id
        month
        status
        vacationDays
        sickDays
        reserveDays
        employeeNote
        submittedAt
        approvedAt
      }
    }
  }
`;

type MyPayrollData = NonNullable<MyPayrollQuery['myPayroll']>;

/**
 * An employee's own payroll: payslips, forms, the month's days and digital payslip consent. Every
 * part of it is checked on the server against the caller's linked worker record.
 */
export function MyPayroll(): ReactElement {
  const [{ data, fetching, error }, refetch] = useQuery({ query: MyPayrollDocument });
  const refresh = (): void => refetch({ requestPolicy: 'network-only' });
  const mine = data?.myPayroll;

  return (
    <PageLayout title={t('My payroll')} description={t('Your payslips, forms and monthly days.')}>
      <PayrollErrorAlert error={error} subject={t('your payroll')} />
      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : mine ? (
        <MyPayrollContent mine={mine} onChange={refresh} />
      ) : error ? null : (
        <Card data-testid="no-linked-worker">
          <CardHeader>
            <CardTitle>{t('No payroll here')}</CardTitle>
            <CardDescription>
              {t(
                'Your login is not linked to an employee of this business. Ask your employer to invite you from your worker page.',
              )}
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </PageLayout>
  );
}

function MyPayrollContent({
  mine,
  onChange,
}: {
  mine: MyPayrollData;
  onChange: () => void;
}): ReactElement {
  const { worker } = mine;
  const [formYear, setFormYear] = useState(new Date().getFullYear() - 1);
  const { downloading, downloadForm } = useDownloadPayrollForm();
  const { fetching: consenting, giveMyPayslipConsent } = useGiveMyPayslipConsent();
  const openInputs = mine.monthInputs.find(input => input.month === mine.openMonth);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{worker.name}</CardTitle>
            <CardDescription>
              {t('Employed since {date}', { date: worker.startDate })}
              {worker.email ? ` · ${worker.email}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {worker.payslipConsent ? (
              <p className="flex items-center gap-2 text-green-800" data-testid="consent-given">
                <ShieldCheck className="size-4" />
                {t('You receive payslips digitally (since {date})', {
                  date: new Date(worker.payslipConsent.consentedAt).toLocaleDateString(),
                })}
              </p>
            ) : (
              <>
                <p className="text-gray-600">
                  {t('By law your employer may send payslips digitally only with your consent.')}
                </p>
                <Button
                  className="w-fit"
                  disabled={consenting}
                  onClick={async () => {
                    if (await giveMyPayslipConsent()) {
                      onChange();
                    }
                  }}
                >
                  <ShieldCheck className="size-4" />
                  {t('I agree to receive payslips digitally')}
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        <SubmitDaysCard month={mine.openMonth} current={openInputs} onSubmitted={onChange} />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('Tax forms')}</CardTitle>
            <CardDescription>
              {t('Form 101 to sign each year, Form 106 after the year ends.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <YearStepper year={formYear} onChange={setFormYear} />
            <Button
              variant="outline"
              className="justify-start"
              disabled={downloading}
              onClick={() =>
                downloadForm({
                  workerId: worker.id,
                  form: PayrollFormKind.Form_101,
                  year: formYear,
                })
              }
            >
              <FileDown className="size-4" />
              {t('Form 101 for {year}', { year: formYear })}
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              disabled={downloading}
              onClick={() =>
                downloadForm({
                  workerId: worker.id,
                  form: PayrollFormKind.Form_106,
                  year: formYear,
                })
              }
            >
              <FileDown className="size-4" />
              {t('Form 106 for {year}', { year: formYear })}
            </Button>
          </CardContent>
        </Card>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold">{t('Payslips')}</h3>
        <PayslipList workerId={worker.id} payslips={mine.payslips} showEmployerCost={false} />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold">{t('Days you reported')}</h3>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Month')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
                <TableHead className="text-end">{t('Vacation')}</TableHead>
                <TableHead className="text-end">{t('Sick')}</TableHead>
                <TableHead className="text-end">{t('Reserve duty')}</TableHead>
                <TableHead>{t('Note')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mine.monthInputs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-gray-500">
                    {t('Nothing reported yet')}
                  </TableCell>
                </TableRow>
              ) : (
                mine.monthInputs.map(input => (
                  <TableRow key={input.id}>
                    <TableCell>{formatMonth(input.month)}</TableCell>
                    <TableCell>
                      <InputsStatusBadge status={input.status} />
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(input.vacationDays)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(input.sickDays)}
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(input.reserveDays)}
                    </TableCell>
                    <TableCell className="text-sm text-gray-600">{input.employeeNote}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}

function SubmitDaysCard({
  month,
  current,
  onSubmitted,
}: {
  month: string;
  current: MyPayrollData['monthInputs'][number] | undefined;
  onSubmitted: () => void;
}): ReactElement {
  const [vacationDays, setVacationDays] = useState(String(current?.vacationDays ?? 0));
  const [sickDays, setSickDays] = useState(String(current?.sickDays ?? 0));
  const [reserveDays, setReserveDays] = useState(String(current?.reserveDays ?? 0));
  const [note, setNote] = useState(current?.employeeNote ?? '');
  const { fetching, submitMyMonthInputs } = useSubmitMyMonthInputs();
  // The open month is the one not finalized yet; with no open month there is nothing to report.
  const closed = !month;
  // What is on the card and not submitted: compared with what was last submitted for the month,
  // as the submit reads it (a blank count is 0, "1.0" is 1, the note is trimmed). The fields are
  // not re-seeded after a submit, so comparing the raw text would keep asking.
  useUnsavedChangesGuard(
    !closed &&
      ((parseOptionalNumber(vacationDays) ?? 0) !== (current?.vacationDays ?? 0) ||
        (parseOptionalNumber(sickDays) ?? 0) !== (current?.sickDays ?? 0) ||
        (parseOptionalNumber(reserveDays) ?? 0) !== (current?.reserveDays ?? 0) ||
        note.trim() !== (current?.employeeNote ?? '')),
    t('You have days you have not submitted. Discard them and leave?'),
  );

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const submitted = await submitMyMonthInputs({
      month,
      vacationDays: parseOptionalNumber(vacationDays) ?? 0,
      sickDays: parseOptionalNumber(sickDays) ?? 0,
      reserveDays: parseOptionalNumber(reserveDays) ?? 0,
      note: note.trim() || null,
    });
    if (submitted) {
      onSubmitted();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          {t('Days in {month}', { month: formatMonth(month) })}
          {current && <InputsStatusBadge status={current.status} />}
        </CardTitle>
        <CardDescription>
          {current?.status === PayrollMonthInputsStatus.Approved
            ? t('Approved. Submitting again replaces them and needs approval again.')
            : t('Vacation, sick and reserve-duty days, for your employer to approve.')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3" data-testid="submit-days">
          <fieldset disabled={closed || fetching} className="grid grid-cols-3 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="my-vacation">{t('Vacation')}</Label>
              <Input
                id="my-vacation"
                type="number"
                step="0.5"
                min="0"
                value={vacationDays}
                onChange={event => setVacationDays(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="my-sick">{t('Sick')}</Label>
              <Input
                id="my-sick"
                type="number"
                step="0.5"
                min="0"
                value={sickDays}
                onChange={event => setSickDays(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="my-reserve">{t('Reserve duty')}</Label>
              <Input
                id="my-reserve"
                type="number"
                step="0.5"
                min="0"
                value={reserveDays}
                onChange={event => setReserveDays(event.target.value)}
              />
            </div>
          </fieldset>
          <Textarea
            aria-label={t('Note')}
            placeholder={t('A note for your employer (optional)')}
            value={note}
            disabled={closed || fetching}
            onChange={event => setNote(event.target.value)}
          />
          <Button type="submit" className="w-fit" disabled={closed || fetching}>
            {t('Submit for approval')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
