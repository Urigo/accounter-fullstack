import { Injectable, Scope } from 'graphql-modules';
import { addMonths } from '@accounter/israeli-payroll';
import { workDaysPerWeekFromTerms } from '../../salaries/helpers/leave-balance.helper.js';
import { LeaveBalancesProvider } from '../../salaries/providers/leave-balances.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { isEmployedInMonth, previousMonth, type YearMonth } from '../helpers/month.helper.js';
import {
  buildEngineWorkerMonth,
  diffAgainstPrevious,
  sumPayslips,
  type MonthOfWorker,
  type PayrollTotalsValue,
  type WorkerDiff,
} from '../helpers/payroll-calculation.helper.js';
import {
  calculateWorkerMonth,
  entitledCreditPoints,
  form102Totals,
  PAYROLL_RULES_VERSION,
  type EngineWorkerMonth,
  type PayslipResult,
  type YtdState,
} from '../helpers/payroll-engine.js';
import {
  buildYtdState,
  lateMonthsOfYear,
  lateMonthsWarning,
  missingMonthsOfYear,
  type HistoryContext,
  type SalaryHistoryRow,
  type StoredHistory,
} from '../helpers/ytd-state.helper.js';
import { EmployeeFactsProvider } from './employee-facts.provider.js';
import { MonthInputsProvider, type MonthInputsRow } from './month-inputs.provider.js';
import { PayrollRunsProvider, payslipOfRow } from './payroll-runs.provider.js';
import { PayrollWorkersProvider, type WorkerRow } from './workers.provider.js';

export interface MonthCalculation {
  month: YearMonth;
  rulesVersion: string;
  payslips: PayslipResult[];
  workerMonths: EngineWorkerMonth[];
  skipped: { workerId: string; reason: string }[];
  /** earlier months of the year that nothing is stored of: see `missingMonthsOfYear` */
  missingMonths: MonthOfWorker[];
  /** earlier months of the year that the payslips make up for: see `lateMonthsOfYear` */
  lateMonths: MonthOfWorker[];
  unapprovedInputs: MonthInputsRow[];
  /** workers on the payroll who have not reported their own days for the month, or that they had none */
  unreportedWorkerIds: string[];
  totals: PayrollTotalsValue;
  previousMonthDiff: WorkerDiff[];
}

/** What a salary record cannot say about a worker, from the worker's current facts. */
export function historyContext(worker: EngineWorkerMonth | undefined): HistoryContext {
  if (!worker) {
    return {};
  }
  return {
    startDate: worker.startDate,
    creditPointsOfMonth: month => entitledCreditPoints(worker, month),
  };
}

/** Runs the calculator over a month of the business, from stored history and inputs. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PayrollCalculationProvider {
  constructor(
    private workersProvider: PayrollWorkersProvider,
    private factsProvider: EmployeeFactsProvider,
    private inputsProvider: MonthInputsProvider,
    private runsProvider: PayrollRunsProvider,
    private salariesProvider: SalariesProvider,
    private leaveBalancesProvider: LeaveBalancesProvider,
  ) {}

  /** The Israeli employees employed in `month`. */
  public async payrollWorkers(ownerId: string, month: YearMonth): Promise<WorkerRow[]> {
    const workers = await this.workersProvider.getWorkersByOwner(ownerId);
    return workers.filter(
      worker =>
        worker.employment_type === 'ISRAELI_EMPLOYEE' &&
        isEmployedInMonth(worker.start_work_date, worker.end_work_date, month),
    );
  }

  /**
   * Salary records of the 11 months before `month`: the tax year so far, and the earlier months a
   * Bituach Leumi additional payment may be spread over.
   */
  private async salaryHistory(
    ownerId: string,
    month: YearMonth,
  ): Promise<(SalaryHistoryRow & { employee_id: string })[]> {
    const from = addMonths(month, -11);
    const to = previousMonth(month);
    if (to < from) {
      return [];
    }
    return this.salariesProvider.getSalaryRecordsByDates({ ownerId, fromDate: from, toDate: to });
  }

  /**
   * Year-to-date state before `month` of each worker. `workers` gives the facts a salary record
   * lacks (start date, credit points); without them imported months count no credit points.
   */
  public async ytdStates(
    ownerId: string,
    workerIds: readonly string[],
    month: YearMonth,
    workers?: ReadonlyMap<string, EngineWorkerMonth>,
  ): Promise<Map<string, YtdState>> {
    const histories = await this.storedHistories(ownerId, workerIds, month, workers);
    return new Map([...histories].map(([workerId, history]) => [workerId, buildYtdState(history)]));
  }

  /** The stored months and leave balances the year-to-date state of each worker is built from. */
  private async storedHistories(
    ownerId: string,
    workerIds: readonly string[],
    month: YearMonth,
    workers?: ReadonlyMap<string, EngineWorkerMonth>,
  ): Promise<Map<string, StoredHistory>> {
    const [salaryRows, leaveRows, payslipLists, openingLists, termsLists] = await Promise.all([
      this.salaryHistory(ownerId, month),
      // vacation and sick balances walk from the start of work or the latest known balance
      this.salariesProvider.getSalaryRecordsByDates({
        ownerId,
        fromDate: '2000-01',
        toDate: previousMonth(month),
      }),
      Promise.all(
        workerIds.map(id => this.runsProvider.finalizedPayslipsByWorkerLoader(ownerId).load(id)),
      ),
      Promise.all(
        workerIds.map(id =>
          this.leaveBalancesProvider.leaveBalancesByEmployeeLoader(ownerId).load(id),
        ),
      ),
      Promise.all(workerIds.map(id => this.factsProvider.termsByWorkerLoader(ownerId).load(id))),
    ]);
    return new Map(
      workerIds.map((workerId, index) => [
        workerId,
        {
          month,
          payslips: payslipLists[index].map(payslipOfRow),
          salaryRows: salaryRows.filter(row => row.employee_id === workerId),
          context: {
            ...historyContext(workers?.get(workerId)),
            leave: {
              rows: leaveRows.filter(row => row.employee_id === workerId),
              openings: openingLists[index],
              workDaysPerWeekOf: workDaysPerWeekFromTerms(termsLists[index]),
            },
          },
        },
      ]),
    );
  }

  public async calculateMonth(ownerId: string, month: YearMonth): Promise<MonthCalculation> {
    const workers = await this.payrollWorkers(ownerId, month);
    const workerIds = workers.map(worker => worker.business_id);

    const [termsLists, fundLists, taxLists, monthInputs] = await Promise.all([
      Promise.all(workerIds.map(id => this.factsProvider.termsByWorkerLoader(ownerId).load(id))),
      Promise.all(
        workerIds.map(id => this.factsProvider.fundAccountsByWorkerLoader(ownerId).load(id)),
      ),
      Promise.all(
        workerIds.map(id => this.factsProvider.taxProfilesByWorkerLoader(ownerId).load(id)),
      ),
      this.inputsProvider.getMonthInputsByMonth(ownerId, month),
    ]);

    const built = new Map<string, { workerMonth: EngineWorkerMonth; warnings: string[] }>();
    const skipped: MonthCalculation['skipped'] = [];
    for (const [index, worker] of workers.entries()) {
      const inputs = monthInputs.find(row => row.employee_id === worker.business_id) ?? null;
      const result = buildEngineWorkerMonth({
        month,
        worker,
        terms: termsLists[index],
        funds: fundLists[index],
        taxProfiles: taxLists[index],
        inputs,
      });
      if (result.ok) {
        built.set(worker.business_id, result);
      } else {
        skipped.push({ workerId: worker.business_id, reason: result.reason });
      }
    }

    const workerMonths = [...built.values()].map(entry => entry.workerMonth);
    const histories = await this.storedHistories(
      ownerId,
      [...built.keys()],
      month,
      new Map(workerMonths.map(workerMonth => [workerMonth.workerId, workerMonth])),
    );
    const payslips = [...built.values()].map(({ workerMonth, warnings }) => {
      const history = histories.get(workerMonth.workerId)!;
      const result = calculateWorkerMonth(workerMonth, buildYtdState(history));
      const lateMonths = lateMonthsOfYear(history);
      if (lateMonths.length) {
        warnings.push(lateMonthsWarning(lateMonths));
      }
      return { ...result, lateMonths, warnings: [...warnings, ...result.warnings] };
    });

    const reported = new Set(
      monthInputs.filter(row => row.submitted_at).map(row => row.employee_id),
    );
    const previous = await this.finalizedPayslipsOfMonth(ownerId, previousMonth(month));
    return {
      month,
      rulesVersion: PAYROLL_RULES_VERSION,
      payslips,
      workerMonths,
      skipped,
      missingMonths: [...histories].flatMap(([workerId, history]) =>
        missingMonthsOfYear(history).map(missing => ({ workerId, month: missing })),
      ),
      lateMonths: payslips.flatMap(({ workerId, lateMonths }) =>
        lateMonths.map(late => ({ workerId, month: late })),
      ),
      unapprovedInputs: monthInputs.filter(row => row.status === 'SUBMITTED'),
      unreportedWorkerIds: [...built.keys()].filter(workerId => !reported.has(workerId)),
      totals: sumPayslips(payslips, form102Totals(month, payslips)),
      previousMonthDiff: diffAgainstPrevious(payslips, previous),
    };
  }

  /** Payslips of the finalized run of a month; empty when the month has none. */
  public async finalizedPayslipsOfMonth(ownerId: string, month: string): Promise<PayslipResult[]> {
    const run = await this.runsProvider.getPayrollRunByMonth(ownerId, month);
    if (!run || run.status !== 'FINALIZED') {
      return [];
    }
    const rows = await this.runsProvider.payslipsByRunLoader(ownerId).load(run.id);
    return rows.map(payslipOfRow);
  }
}
