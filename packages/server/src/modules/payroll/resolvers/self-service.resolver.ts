import { GraphQLError } from 'graphql';
import { currentMonth, parseYearMonth, previousMonth } from '../helpers/month.helper.js';
import { assertCanSubmitOwnInputs } from '../helpers/payroll-access.helper.js';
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
    openMonth: async ({ worker }, _, { injector }) => {
      const runs = await injector.get(PayrollRunsProvider).getPayrollRuns(worker.owner_id, null);
      const finalized = new Set(
        runs.filter(run => run.status === 'FINALIZED').map(run => run.month),
      );
      // the earliest of last month and this month whose payroll is not finalized
      const last = previousMonth(currentMonth());
      return finalized.has(last) ? currentMonth() : last;
    },
  },
};
