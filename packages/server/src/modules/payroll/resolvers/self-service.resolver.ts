import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { dateToTimelessDateString } from '../../../shared/helpers/index.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import {
  assertPortion,
  leaveDatesInRange,
  leaveTotals,
  monthOfDate,
} from '../helpers/leave-days.helper.js';
import {
  currentMonth,
  nextMonth,
  parseYearMonth,
  previousMonth,
  type YearMonth,
} from '../helpers/month.helper.js';
import { assertCanSubmitOwnInputs } from '../helpers/payroll-access.helper.js';
import { EmployeeFactsProvider } from '../providers/employee-facts.provider.js';
import { LeaveDaysProvider, type LeaveDayRow } from '../providers/leave-days.provider.js';
import { MonthInputsProvider } from '../providers/month-inputs.provider.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import { PayrollRunsProvider, payslipOfRow } from '../providers/payroll-runs.provider.js';
import { PayrollWorkersProvider } from '../providers/workers.provider.js';
import type { PayrollModule } from '../types.js';
import { blankToNull } from './workers.resolver.js';

function assertDays(value: number | null | undefined, name: string) {
  if (value != null && (value < 0 || value > 31)) {
    throw new GraphQLError(`${name} must be between 0 and 31`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

/** A month is closed once its payroll is finalized or the worker has salary records for it. */
async function isMonthClosed(
  injector: Injector,
  ownerId: string,
  workerId: string,
  month: YearMonth,
): Promise<boolean> {
  const run = await injector.get(PayrollRunsProvider).getPayrollRunByMonth(ownerId, month);
  if (run?.status === 'FINALIZED') {
    return true;
  }
  const records = await injector
    .get(SalariesProvider)
    .getSalaryRecordsByMonthLoader.load({ ownerId, month });
  return records.some(record => record.employee_id === workerId);
}

/** Last month while it is open, otherwise this month. */
async function openMonthOf(
  injector: Injector,
  worker: { owner_id: string; business_id: string },
): Promise<YearMonth> {
  const last = previousMonth(currentMonth());
  return (await isMonthClosed(injector, worker.owner_id, worker.business_id, last))
    ? currentMonth()
    : last;
}

function leaveDayDate(row: Pick<LeaveDayRow, 'date'>): string {
  return typeof row.date === 'string' ? row.date : dateToTimelessDateString(row.date);
}

function monthClosedError(month: string) {
  return new GraphQLError(`The payroll of ${month} is closed: it is finalized or paid`, {
    extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
  });
}

/** Adds up each month's logged days into its month inputs, which go to the owner for approval. */
async function submitLeaveTotals(
  injector: Injector,
  worker: { owner_id: string; business_id: string },
  months: Iterable<YearMonth>,
  userId: string,
) {
  const days = await injector
    .get(LeaveDaysProvider)
    .leaveDaysByWorkerLoader(worker.owner_id)
    .load(worker.business_id);
  const logged = days.map(day => ({
    date: leaveDayDate(day),
    kind: day.kind,
    portion: Number(day.portion),
  }));
  const inputs = injector.get(MonthInputsProvider);
  const existing = await inputs.inputsByWorkerLoader(worker.owner_id).load(worker.business_id);
  for (const month of months) {
    await inputs.submitOwnMonthInputs({
      ownerId: worker.owner_id,
      workerId: worker.business_id,
      month,
      ...leaveTotals(logged, month),
      note: existing.find(row => row.month === month)?.employee_note ?? null,
      userId,
    });
  }
}

/** The latest work week of the worker's terms (5 or 6 days), for skipping the weekend. */
async function workDaysPerWeek(
  injector: Injector,
  worker: { owner_id: string; business_id: string },
  month: YearMonth,
): Promise<number> {
  const terms = await injector
    .get(EmployeeFactsProvider)
    .termsByWorkerLoader(worker.owner_id)
    .load(worker.business_id);
  const current = terms
    .filter(row => row.effective_from <= month)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
  return Number(current?.work_days_per_week ?? 5);
}

/**
 * Self-service: every resolver here reads or writes only the caller's own worker record, found
 * by the caller's user id in the business they act for (`PayrollAccessProvider`).
 */
export const selfServiceResolvers: PayrollModule.Resolvers = {
  Query: {
    myPayroll: async (_, __, { injector }) => {
      const worker = await injector.get(PayrollAccessProvider).getCallerWorker();
      return worker ? { worker } : null;
    },
  },
  Mutation: {
    submitMyMonthInputs: async (
      _,
      { month, vacationDays, sickDays, reserveDays, note },
      { injector },
    ) => {
      const access = injector.get(PayrollAccessProvider);
      const caller = await access.getCaller();
      const target = parseYearMonth(month);
      assertDays(vacationDays, 'vacationDays');
      assertDays(sickDays, 'sickDays');
      assertDays(reserveDays, 'reserveDays');
      if (note && note.length > 2000) {
        throw new GraphQLError('note is too long', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      if (target > currentMonth()) {
        throw new GraphQLError('Days can not be entered for a future month', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const worker = await access.getCallerWorker();
      const run = await injector
        .get(PayrollRunsProvider)
        .getPayrollRunByMonth(caller.businessId, target);
      const checked = { caller, worker, runStatus: run?.status ?? null };
      assertCanSubmitOwnInputs(checked);
      if (await isMonthClosed(injector, caller.businessId, checked.worker.business_id, target)) {
        throw monthClosedError(target);
      }
      return injector.get(MonthInputsProvider).submitOwnMonthInputs({
        ownerId: caller.businessId,
        workerId: checked.worker.business_id,
        month: target,
        vacationDays,
        sickDays,
        reserveDays: reserveDays ?? 0,
        note: blankToNull(note),
        userId: caller.userId!,
      });
    },
    logMyLeaveDays: async (_, { from, to, kind, portion, note }, { injector }) => {
      const access = injector.get(PayrollAccessProvider);
      const caller = await access.getCaller();
      const checked = { caller, worker: await access.getCallerWorker(), runStatus: null };
      assertCanSubmitOwnInputs(checked);
      const worker = checked.worker;
      const wholeOrHalf = portion ?? 1;
      assertPortion(wholeOrHalf);
      if (note && note.length > 500) {
        throw new GraphQLError('note is too long', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      const dates = leaveDatesInRange(
        from,
        to,
        await workDaysPerWeek(injector, worker, monthOfDate(from)),
      );
      const months = [...new Set(dates.map(monthOfDate))];
      const open = await openMonthOf(injector, worker);
      let latest = currentMonth();
      for (let step = 0; step < 12; step++) {
        latest = nextMonth(latest);
      }
      for (const month of months) {
        if (month < open) {
          throw monthClosedError(month);
        }
        if (month > latest) {
          throw new GraphQLError('Days can be logged up to twelve months ahead', {
            extensions: { code: 'BAD_USER_INPUT' },
          });
        }
        if (await isMonthClosed(injector, worker.owner_id, worker.business_id, month)) {
          throw monthClosedError(month);
        }
      }
      const rows = await injector.get(LeaveDaysProvider).logLeaveDays({
        ownerId: worker.owner_id,
        workerId: worker.business_id,
        dates,
        kind,
        portion: wholeOrHalf,
        note: blankToNull(note),
        userId: caller.userId!,
      });
      await submitLeaveTotals(injector, worker, months, caller.userId!);
      return rows;
    },
    removeMyLeaveDay: async (_, { id }, { injector }) => {
      const access = injector.get(PayrollAccessProvider);
      const caller = await access.getCaller();
      const checked = { caller, worker: await access.getCallerWorker(), runStatus: null };
      assertCanSubmitOwnInputs(checked);
      const worker = checked.worker;
      const leaveDays = injector.get(LeaveDaysProvider);
      const day = (
        await leaveDays.leaveDaysByWorkerLoader(worker.owner_id).load(worker.business_id)
      ).find(row => row.id === id);
      if (!day) {
        throw new GraphQLError('No such logged day', { extensions: { code: 'NOT_FOUND' } });
      }
      const month = monthOfDate(leaveDayDate(day));
      if (
        month < (await openMonthOf(injector, worker)) ||
        (await isMonthClosed(injector, worker.owner_id, worker.business_id, month))
      ) {
        throw monthClosedError(month);
      }
      await leaveDays.deleteLeaveDay({
        id,
        ownerId: worker.owner_id,
        workerId: worker.business_id,
      });
      await submitLeaveTotals(injector, worker, [month], caller.userId!);
      return true;
    },
    giveMyPayslipConsent: async (_, __, { injector }) => {
      const access = injector.get(PayrollAccessProvider);
      const worker = await access.requireCallerWorker();
      const workers = injector.get(PayrollWorkersProvider);
      if (!worker.payslip_consent_at) {
        await workers.setPayslipConsent(worker.owner_id, worker.business_id, {
          consentedAt: new Date(),
          method: 'SELF_SERVICE',
        });
      }
      return (await workers.workerByIdLoader(worker.owner_id).load(worker.business_id))!;
    },
  },
  MyPayroll: {
    payslips: async ({ worker }, _, { injector }) => {
      const rows = await injector
        .get(PayrollRunsProvider)
        .finalizedPayslipsByWorkerLoader(worker.owner_id)
        .load(worker.business_id);
      return rows.map(row => ({ id: row.id, runId: row.run_id, result: payslipOfRow(row) }));
    },
    monthInputs: async ({ worker }, _, { injector }) => {
      let since = currentMonth();
      for (let step = 0; step < 11; step++) {
        since = previousMonth(since);
      }
      const rows = await injector
        .get(MonthInputsProvider)
        .inputsByWorkerLoader(worker.owner_id)
        .load(worker.business_id);
      return rows.filter(row => row.month >= since);
    },
    openMonth: ({ worker }, _, { injector }) => openMonthOf(injector, worker),
    leaveDays: async ({ worker }, _, { injector }) => {
      const open = await openMonthOf(injector, worker);
      const rows = await injector
        .get(LeaveDaysProvider)
        .leaveDaysByWorkerLoader(worker.owner_id)
        .load(worker.business_id);
      return rows.filter(row => monthOfDate(leaveDayDate(row)) >= open);
    },
  },
  PayrollLeaveDay: {
    id: row => row.id,
    date: row => leaveDayDate(row) as `${number}-${number}-${number}`,
    kind: row => row.kind as 'VACATION' | 'SICK' | 'RESERVE',
    portion: row => Number(row.portion),
    note: row => row.note,
  },
};
