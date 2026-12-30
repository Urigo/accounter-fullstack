import { useState, type FormEvent, type ReactElement } from 'react';
import { ExternalLink, FileDown, ShieldCheck, Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  PayrollFormKind,
  PayrollLeaveKind,
  PayrollMonthInputsStatus,
} from '../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { formatMonth, formatNumber, parseOptionalNumber } from '../../../helpers/payroll.js';
import { useDownloadPayrollForm } from '../../../hooks/use-download-payroll-form.js';
import {
  useGiveMyPayslipConsent,
  useLogMyLeaveDays,
  useRemoveMyLeaveDay,
  useSubmitMyMonthInputs,
} from '../../../hooks/use-payroll-self-service.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { dateLocale, numericDateLocale, t } from '../../../i18n/index.js';
import type { MyPayrollQuery } from '../../../relay/__generated__/MyPayrollQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Textarea } from '../../ui/textarea.js';
import { PartialForm106Note } from '../partial-form-106-note.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayslipList } from '../payslip-list.js';
import { YearStepper } from '../period-pickers.js';
import { InputsStatusBadge } from '../status-badges.js';

const myPayrollQuery = graphql`
  query MyPayrollQuery {
    myPayroll {
      openMonth
      leaveDays {
        id
        date
        kind
        portion
        note
      }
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
        ...PayslipList_payslips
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

/** The Tax Authority's page of the blank Form 101, the one an employee signs. */
const OFFICIAL_FORM_101 = 'https://www.gov.il/he/service/itc101';

type MyPayrollData = NonNullable<MyPayrollQuery['response']['myPayroll']>;
type LeaveDay = MyPayrollData['leaveDays'][number];

const LEAVE_KINDS: Array<{ kind: PayrollLeaveKind; label: string }> = [
  { kind: PayrollLeaveKind.Vacation, label: t('Vacation') },
  { kind: PayrollLeaveKind.Sick, label: t('Sick') },
  { kind: PayrollLeaveKind.Reserve, label: t('Reserve duty') },
];

function leaveKindLabel(kind: PayrollLeaveKind): string {
  return LEAVE_KINDS.find(option => option.kind === kind)?.label ?? kind;
}

/** Today in the browser's time zone, YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function formatDay(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString(dateLocale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/**
 * An employee's own payroll: payslips, forms, the month's days and digital payslip consent. Every
 * part of it is checked on the server against the caller's linked worker record.
 */
export function MyPayroll(): ReactElement {
  return (
    <RelayProvider>
      <MyPayrollScreen />
    </RelayProvider>
  );
}

function MyPayrollScreen(): ReactElement {
  const [{ data, fetching, error }, refresh] = useSectionQuery<MyPayrollQuery>(
    myPayrollQuery,
    {},
    { quiet: true },
  );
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
  // This year's Form 101 is the one to sign; last year's Form 106 is one step back.
  const [formYear, setFormYear] = useState(new Date().getFullYear());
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
                  date: new Date(worker.payslipConsent.consentedAt).toLocaleDateString(
                    numericDateLocale,
                  ),
                })}
              </p>
            ) : (
              <>
                <p className="text-gray-600">
                  {t('By law your employer may send payslips digitally only with your consent.')}
                </p>
                <Button
                  className="h-auto w-fit text-start whitespace-normal"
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

        <LogDaysCard openMonth={mine.openMonth} onLogged={onChange} />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('Tax forms')}</CardTitle>
            <CardDescription>
              {t(
                'Form 101 here is a draft: each year, copy it to the official form and sign that form. Form 106 is ready after the year ends.',
              )}{' '}
              <a
                href={OFFICIAL_FORM_101}
                target="_blank"
                rel="noreferrer"
                className="text-blue-700 underline"
              >
                {t('Official Form 101 on the Tax Authority site')}
                <ExternalLink className="ms-1 inline size-3" />
              </a>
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
            <PartialForm106Note year={formYear} />
          </CardContent>
        </Card>
      </div>

      <LeaveDaysSection
        days={mine.leaveDays}
        monthInputs={mine.monthInputs}
        openMonth={mine.openMonth}
        openInputs={openInputs}
        onChange={onChange}
      />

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
                <TableHead className="text-end rtl:text-start">{t('Vacation')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Sick')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Reserve duty')}</TableHead>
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
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      {formatNumber(input.vacationDays)}
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      {formatNumber(input.sickDays)}
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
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

/** Log a day off as it happens: today by default, or a range for a planned vacation. */
function LogDaysCard({
  openMonth,
  onLogged,
}: {
  openMonth: string;
  onLogged: () => void;
}): ReactElement {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<PayrollLeaveKind>(PayrollLeaveKind.Sick);
  const [halfDay, setHalfDay] = useState(false);
  const [note, setNote] = useState('');
  const { fetching, logMyLeaveDays } = useLogMyLeaveDays();
  const isRange = !!to && to !== from;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const logged = await logMyLeaveDays({
      from: from as TimelessDateString,
      to: isRange ? (to as TimelessDateString) : null,
      kind,
      portion: halfDay && !isRange ? 0.5 : 1,
      note: note.trim() || null,
    });
    if (logged) {
      setTo('');
      setHalfDay(false);
      setNote('');
      onLogged();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('Log a day off')}</CardTitle>
        <CardDescription>
          {t(
            'Sick today, or planning a vacation? Log it here. Your month adds up by itself and goes to your employer for approval.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3" data-testid="log-days">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('Kind of day')}>
            {LEAVE_KINDS.map(option => (
              <Button
                key={option.kind}
                type="button"
                role="radio"
                aria-checked={kind === option.kind}
                variant={kind === option.kind ? 'default' : 'outline'}
                size="sm"
                onClick={() => setKind(option.kind)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="leave-from">{t('Date')}</Label>
              <Input
                id="leave-from"
                type="date"
                required
                min={`${openMonth}-01`}
                value={from}
                onChange={event => setFrom(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="leave-to">{t('Until (optional)')}</Label>
              <Input
                id="leave-to"
                type="date"
                min={from}
                value={to}
                onChange={event => setTo(event.target.value)}
              />
            </div>
          </div>
          {isRange ? (
            <p className="text-xs text-gray-500">
              {t(
                'Fridays and Saturdays in the range are skipped. Remove holidays from the list below.',
              )}
            </p>
          ) : (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={halfDay}
                onChange={event => setHalfDay(event.target.checked)}
              />
              {t('Half a day')}
            </label>
          )}
          <Input
            aria-label={t('Note')}
            placeholder={t('A note for your employer (optional)')}
            value={note}
            maxLength={500}
            onChange={event => setNote(event.target.value)}
          />
          <Button type="submit" className="w-fit" disabled={fetching || !from}>
            {isRange ? t('Log days') : t('Log day')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/** The days logged from the open month on, by month, with the month's totals and status. */
function LeaveDaysSection({
  days,
  monthInputs,
  openMonth,
  openInputs,
  onChange,
}: {
  days: readonly LeaveDay[];
  monthInputs: MyPayrollData['monthInputs'];
  openMonth: string;
  openInputs: MyPayrollData['monthInputs'][number] | undefined;
  onChange: () => void;
}): ReactElement {
  const { fetching, removeMyLeaveDay } = useRemoveMyLeaveDay();
  const [typingTotals, setTypingTotals] = useState(false);
  const months = [...new Set([openMonth, ...days.map(day => day.date.slice(0, 7))])].sort();
  const openMonthHasDays = days.some(day => day.date.startsWith(openMonth));

  return (
    <section className="flex flex-col gap-2" data-testid="leave-days">
      <h3 className="text-lg font-semibold">{t('Your days off')}</h3>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {months.map(month => {
          const inMonth = days.filter(day => day.date.startsWith(month));
          const inputs = monthInputs.find(input => input.month === month);
          return (
            <Card key={month}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  {formatMonth(month)}
                  {inputs && inMonth.length > 0 && <InputsStatusBadge status={inputs.status} />}
                </CardTitle>
                <CardDescription>
                  {inMonth.length === 0
                    ? t('Nothing logged yet.')
                    : LEAVE_KINDS.map(option => {
                        const total = inMonth
                          .filter(day => day.kind === option.kind)
                          .reduce((sum, day) => sum + day.portion, 0);
                        return total ? `${option.label} ${formatNumber(total)}` : null;
                      })
                        .filter(Boolean)
                        .join(' · ')}
                </CardDescription>
              </CardHeader>
              {inMonth.length > 0 && (
                <CardContent>
                  <ul className="flex flex-col divide-y text-sm">
                    {inMonth.map(day => (
                      <li key={day.id} className="flex items-center gap-3 py-1.5">
                        <span className="w-28 tabular-nums">{formatDay(day.date)}</span>
                        <span className="w-24">{leaveKindLabel(day.kind)}</span>
                        <span className="w-16 text-gray-500">
                          {day.portion === 0.5 ? t('Half day') : ''}
                        </span>
                        <span className="flex-1 truncate text-gray-500">{day.note}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('Remove {date}', { date: day.date })}
                          disabled={fetching}
                          onClick={async () => {
                            if (await removeMyLeaveDay(day.id)) {
                              onChange();
                            }
                          }}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
      {!openMonthHasDays &&
        (typingTotals ? (
          <SubmitDaysCard month={openMonth} current={openInputs} onSubmitted={onChange} />
        ) : (
          <Button variant="link" className="w-fit px-0" onClick={() => setTypingTotals(true)}>
            {t("Rather type {month}'s totals?", { month: formatMonth(openMonth) })}
          </Button>
        ))}
    </section>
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
