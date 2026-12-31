import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { FundsProvider } from '../../salaries/providers/funds.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  calculateChargePayroll,
  finalizeContexts,
  reconcileChargePayroll,
} from '../helpers/charge-payroll.helper.js';
import { monthClosedFor } from '../helpers/closed-month.helper.js';
import { payslipToSalaryRecord } from '../helpers/finalize-mapping.helper.js';
import { form106Warnings } from '../helpers/form106-coverage.helper.js';
import {
  recordedFormMonths,
  type RecordedFormMonth,
} from '../helpers/form106-salary-records.helper.js';
import {
  form126Warnings,
  leftOutOfForm126Warning,
  missingForm126Details,
  type Form126CoverageEntry,
} from '../helpers/form126-coverage.helper.js';
import { fundPaymentsOf } from '../helpers/fund-payments.helper.js';
import { salaryChargesOfMonth } from '../helpers/month-salary-charges.helper.js';
import {
  currentMonth,
  monthRange,
  parseYearMonth,
  pickEffective,
  previousMonth,
  toYearMonth,
  type YearMonth,
} from '../helpers/month.helper.js';
import {
  assertCanDownloadForm,
  canReadPayroll,
  EMPLOYER_FORMS,
  forbidden,
} from '../helpers/payroll-access.helper.js';
import {
  buildEngineWorkerMonth,
  diffAgainstPrevious,
  fundAccountInMonth,
  taxProfileInMonth,
  toEngineTaxProfile,
  workerName,
  workersByMonth,
} from '../helpers/payroll-calculation.helper.js';
import {
  auditHistory,
  entitledCreditPoints,
  PAYROLL_RULES_VERSION,
  recordedPayslipOf,
  type AuditHistoryEntry,
  type PayslipResult,
} from '../helpers/payroll-engine.js';
import {
  buildRunFiles,
  form126File,
  form126LastMonth,
  formFileName,
  renderPayrollForm,
  type FormWorker,
  type FundPayment,
  type PayrollFormRequest,
  type PayrollFund,
  type RunWorker,
} from '../helpers/payroll-forms.js';
import {
  classifyAuditedMonths,
  copiedSalaryMonthFindings,
  incompleteYtdFindings,
  recordedPayslipOfSalaryRow,
  salaryRowAsWorkerMonth,
} from '../helpers/salary-history-audit.helper.js';
import { monthsLeftOutBy, type SalaryHistoryRow } from '../helpers/ytd-state.helper.js';
import { EmployeeFactsProvider, type TaxProfileRow } from '../providers/employee-facts.provider.js';
import { MonthInputsProvider } from '../providers/month-inputs.provider.js';
import { PayrollAccessProvider } from '../providers/payroll-access.provider.js';
import { PayrollCalculationProvider } from '../providers/payroll-calculation.provider.js';
import { PayrollEmployerSettingsProvider } from '../providers/payroll-employer-settings.provider.js';
import {
  PayrollRunsProvider,
  payslipOfRow,
  type PayrollRunRow,
  type StoredRunTotals,
} from '../providers/payroll-runs.provider.js';
import { PayrollWorkersProvider, type WorkerRow } from '../providers/workers.provider.js';
import type {
  PayrollAuditProto,
  PayrollModule,
  PayrollPreviewProto,
  PayrollRunFilesResultProto,
  PayrollTotalsProto,
  PayslipProto,
} from '../types.js';
import {
  blankToNull,
  ownerOnly,
  payrollReaderOnly,
  requireWorker,
  reviewerOnly,
} from './workers.resolver.js';

const numberOrNull = (value: string | number | null) => (value == null ? null : Number(value));
const jsonArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

function storedTotals(run: PayrollRunRow): StoredRunTotals {
  const totals = (run.totals ?? {}) as Partial<StoredRunTotals>;
  return { totals: totals.totals ?? {}, skippedWorkers: totals.skippedWorkers ?? [] };
}

async function runPayslips(injector: Injector, run: PayrollRunRow): Promise<PayslipProto[]> {
  const rows = await injector
    .get(PayrollRunsProvider)
    .payslipsByRunLoader(run.owner_id)
    .load(run.id);
  return rows.map(row => ({ id: row.id, runId: row.run_id, result: payslipOfRow(row) }));
}

async function requireRun(injector: Injector, ownerId: string, month: string) {
  const run = await injector.get(PayrollRunsProvider).getPayrollRunByMonth(ownerId, month);
  if (!run) {
    throw new GraphQLError(`There is no payroll run for ${month}`, {
      extensions: { code: 'PAYROLL_RUN_NOT_FOUND' },
    });
  }
  return run;
}

export function formWorker(
  worker: WorkerRow,
  jobPercentage: number | null = null,
  /** the tax profile's marital status, used when the worker record has none */
  maritalStatus: string | null = null,
): FormWorker {
  return {
    id: worker.business_id,
    firstName: worker.first_name,
    lastName: worker.last_name,
    name: workerName(worker),
    nationalId: worker.national_id,
    birthDate: worker.birth_date,
    gender: worker.gender,
    maritalStatus: worker.family_status ?? maritalStatus,
    address: worker.address,
    phone: worker.phone_number,
    email: worker.email,
    startDate: worker.start_work_date,
    endDate: worker.end_work_date,
    israelResident: worker.israel_resident,
    controllingShareholder: worker.controlling_shareholder,
    kibbutzMember: worker.kibutz_member,
    healthFund: worker.kupat_holim,
    jobPercentage,
    pensionPolicyNumber: worker.pension_policy_number,
    trainingFundPolicyNumber: worker.training_fund_policy_number,
    bankAccount: {
      bankNumber: worker.bank_number,
      branchNumber: worker.branch_number,
      accountNumber: worker.account_number,
    },
  };
}

async function payrollFunds(injector: Injector): Promise<PayrollFund[]> {
  const funds = await injector.get(FundsProvider).getAllFunds();
  return funds.map(fund => ({
    id: fund.id,
    name: fund.name,
    otsarId: fund.otsar_id,
    managingCompanyId: fund.managing_company_id,
    type: fund.type,
  }));
}

/** The salary records of a tax year, of every worker of the owner. */
const salaryRecordsOfYear = (injector: Injector, ownerId: string, year: number) =>
  injector
    .get(SalariesProvider)
    .getSalaryRecordsByDates({ ownerId, fromDate: `${year}-01`, toDate: `${year}-12` });

/**
 * The months of a worker's Forms 106 and 126 that were paid outside payroll runs, from the salary
 * records of the year (other workers' are ignored).
 */
function recordedMonthsOfWorker(params: {
  worker: WorkerRow;
  year: number;
  payslips: readonly PayslipResult[];
  records: Awaited<ReturnType<typeof salaryRecordsOfYear>>;
  taxProfiles: readonly TaxProfileRow[];
}): RecordedFormMonth[] {
  const { worker, year, payslips, records, taxProfiles } = params;
  return recordedFormMonths({
    year,
    rows: records.filter(record => record.employee_id === worker.business_id),
    payslips,
    startDate: worker.start_work_date,
    creditPointsOfMonth: month =>
      entitledCreditPoints(
        {
          gender: worker.gender,
          israelResident: worker.israel_resident ?? true,
          taxProfile: toEngineTaxProfile(taxProfileInMonth(taxProfiles, month)),
        },
        month,
      ),
  });
}

/**
 * The workers of a tax year's Form 126: everyone with a finalized payslip or a salary record in it.
 * The warnings name the fields that the stored data does not fill, and the workers who have only
 * salary records and lack a detail the file cannot be written without. Those are left out, so that
 * one of them does not keep the form of all the others from being produced.
 */
async function form126Workers(
  injector: Injector,
  ownerId: string,
  year: number,
  /** the report covers the months up to it */
  lastMonth = 12,
) {
  const until = toYearMonth(year, lastMonth);
  const runs = injector.get(PayrollRunsProvider);
  const facts = injector.get(EmployeeFactsProvider);
  const [all, records] = await Promise.all([
    injector.get(PayrollWorkersProvider).getWorkersByOwner(ownerId),
    salaryRecordsOfYear(injector, ownerId, year),
  ]);
  const recordsByWorker = Map.groupBy(
    records.filter(record => record.month <= until),
    record => record.employee_id,
  );
  const found = await Promise.all(
    all.map(async (worker): Promise<Form126CoverageEntry> => {
      const [rows, taxProfiles, funds] = await Promise.all([
        runs.finalizedPayslipsByWorkerLoader(ownerId).load(worker.business_id),
        facts.taxProfilesByWorkerLoader(ownerId).load(worker.business_id),
        facts.fundAccountsByWorkerLoader(ownerId).load(worker.business_id),
      ]);
      const payslips = rows
        .filter(row => row.month.startsWith(`${year}-`) && row.month <= until)
        .map(row => payslipOfRow(row))
        .reverse();
      const profile = taxProfileInMonth(taxProfiles, until);
      return {
        worker: formWorker(worker, null, profile?.marital_status ?? null),
        payslips,
        recordedMonths: recordedMonthsOfWorker({
          worker,
          year,
          payslips,
          records: recordsByWorker.get(worker.business_id) ?? [],
          taxProfiles,
        }),
        taxProfile: toEngineTaxProfile(profile),
        disabilityRateOfMonth: month =>
          numberOrNull(fundAccountInMonth(funds, 'PENSION', month)?.disability_rate ?? null),
      };
    }),
  );

  const workers: Form126CoverageEntry[] = [];
  const leftOut: string[] = [];
  for (const entry of found) {
    const months = entry.recordedMonths.map(({ month }) => month);
    if (entry.payslips.length === 0 && months.length === 0) {
      continue;
    }
    const missing = entry.payslips.length ? [] : missingForm126Details(entry.worker);
    if (missing.length) {
      leftOut.push(leftOutOfForm126Warning({ worker: entry.worker, missing, months }));
    } else {
      workers.push(entry);
    }
  }
  if (!workers.length && leftOut.length) {
    throw new GraphQLError(leftOut.join('\n'), {
      extensions: { code: 'PAYROLL_FORM_INVALID', issues: leftOut },
    });
  }
  return { workers, warnings: [...leftOut, ...form126Warnings({ year, workers })] };
}

/** How the salary charge of a run paid each fund; of none before the run has its charge. */
async function fundPaymentsOfRun(injector: Injector, run: PayrollRunRow) {
  if (!run.charge_id) {
    return () => null;
  }
  const [transactions, { salaries }] = await Promise.all([
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(run.charge_id),
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
  ]);
  return fundPaymentsOf(transactions, salaries.batchedFundsBusinessId);
}

/**
 * Produces the files of a run (pension file per fund, Bituach Leumi report, Form 102, MASAV) and
 * stores them in place of its earlier generated files.
 */
export async function generateRunFiles(
  injector: Injector,
  params: {
    ownerId: string;
    run: PayrollRunRow;
    userId: string | null;
    paymentDate?: string | null;
    /** what the owner entered, in place of what the salary charge says */
    fundsPayment?: FundPayment;
  },
): Promise<PayrollRunFilesResultProto> {
  const { ownerId, run } = params;
  const month = run.month as YearMonth;
  const facts = injector.get(EmployeeFactsProvider);
  const workers = injector.get(PayrollWorkersProvider).workerByIdLoader(ownerId);
  const payslips = (await runPayslips(injector, run)).map(payslip => payslip.result);
  const entries: RunWorker[] = [];
  for (const payslip of payslips) {
    const [worker, terms, funds] = await Promise.all([
      workers.load(payslip.workerId),
      facts.termsByWorkerLoader(ownerId).load(payslip.workerId),
      facts.fundAccountsByWorkerLoader(ownerId).load(payslip.workerId),
    ]);
    if (!worker) {
      continue;
    }
    const term = pickEffective(terms, month);
    entries.push({
      worker: formWorker(worker, term ? Number(term.job_percentage) : null),
      payslip,
      pensionSection14: fundAccountInMonth(funds, 'PENSION', month)?.section_14 ?? false,
      trainingFundSection14: fundAccountInMonth(funds, 'TRAINING_FUND', month)?.section_14 ?? false,
    });
  }
  const [employer, funds, paymentOnCharge] = await Promise.all([
    injector.get(PayrollEmployerSettingsProvider).getEmployer(ownerId),
    payrollFunds(injector),
    fundPaymentsOfRun(injector, run),
  ]);
  const built = await buildRunFiles({
    employer,
    month,
    entries,
    funds,
    paymentDate: params.paymentDate ?? null,
    fundPayment: fundId => {
      const paid = paymentOnCharge(fundId);
      return {
        date: params.fundsPayment?.date ?? paid?.date,
        reference: params.fundsPayment?.reference ?? paid?.reference,
      };
    },
  });
  const files = await injector.get(PayrollRunsProvider).replaceRunFiles({
    ownerId,
    runId: run.id,
    userId: params.userId,
    files: built.files,
  });
  return { files, skipped: built.skipped };
}

export const payrollRunsResolvers: PayrollModule.Resolvers = {
  Query: {
    payrollPreview: async (_, { month }, { injector }): Promise<PayrollPreviewProto> => {
      const { ownerId } = await payrollReaderOnly(injector);
      const target = parseYearMonth(month);
      const calculation = await injector
        .get(PayrollCalculationProvider)
        .calculateMonth(ownerId, target);
      return {
        ownerId,
        month: target,
        rulesVersion: calculation.rulesVersion,
        payslips: calculation.payslips.map(result => ({
          id: `preview:${result.workerId}:${target}`,
          runId: null,
          result,
        })),
        totals: calculation.totals,
        skippedWorkers: calculation.skipped,
        missingMonths: workersByMonth(calculation.missingMonths, calculation.workerMonths),
        lateMonths: workersByMonth(calculation.lateMonths, calculation.workerMonths),
        unapprovedInputs: calculation.unapprovedInputs,
        unreportedWorkerIds: calculation.unreportedWorkerIds,
        previousMonthDiff: calculation.previousMonthDiff,
      };
    },
    payrollRun: async (_, { month }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      return injector.get(PayrollRunsProvider).getPayrollRunByMonth(ownerId, parseYearMonth(month));
    },
    payrollRuns: async (_, { year }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      return injector.get(PayrollRunsProvider).getPayrollRuns(ownerId, year ?? null);
    },
    payrollRunFiles: async (_, { month }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      const run = await injector
        .get(PayrollRunsProvider)
        .getPayrollRunByMonth(ownerId, parseYearMonth(month));
      if (!run) {
        return [];
      }
      return injector.get(PayrollRunsProvider).filesByRunLoader(ownerId).load(run.id);
    },
    payrollMonthSalaryCharges: async (_, { month }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      return salaryChargesOfMonth(injector, ownerId, parseYearMonth(month));
    },
    payrollAudit: async (_, { fromMonth, toMonth }, { injector }): Promise<PayrollAuditProto> => {
      const { ownerId } = await payrollReaderOnly(injector);
      const from = parseYearMonth(fromMonth, 'fromMonth');
      const to = parseYearMonth(toMonth, 'toMonth');
      const months = monthRange(from, to);
      if (months.length === 0 || months.length > 60) {
        throw new GraphQLError('The audit range must be 1 to 60 months', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const runs = injector.get(PayrollRunsProvider);
      const workers = injector.get(PayrollWorkersProvider).workerByIdLoader(ownerId);
      const facts = injector.get(EmployeeFactsProvider);
      const inputs = injector.get(MonthInputsProvider);
      const calculation = injector.get(PayrollCalculationProvider);

      const salaries = injector.get(SalariesProvider);

      const history: AuditHistoryEntry[] = [];
      const auditedPerMonth = new Map<string, number>();
      const recordsByMonth = new Map<
        string,
        Awaited<ReturnType<typeof salaries.getSalaryRecordsByMonthLoader.load>>
      >();
      const onPayslips = new Set<string>();
      // of each worker's latest month so far: the earlier months that its payslip leaves out
      const leftOutByLatest = new Map<string, readonly YearMonth[]>();
      const addMonth = async (
        month: YearMonth,
        workerId: string,
        stored: PayslipResult | SalaryHistoryRow,
      ): Promise<void> => {
        // a row of a worker that is not the owner's, or one the engine cannot build, is not audited
        const worker = await workers.load(workerId);
        if (!worker) {
          return;
        }
        const [terms, funds, taxProfiles, workerInputs] = await Promise.all([
          facts.termsByWorkerLoader(ownerId).load(worker.business_id),
          facts.fundAccountsByWorkerLoader(ownerId).load(worker.business_id),
          facts.taxProfilesByWorkerLoader(ownerId).load(worker.business_id),
          inputs.inputsByWorkerLoader(ownerId).load(worker.business_id),
        ]);
        const built = buildEngineWorkerMonth({
          month,
          worker,
          terms,
          funds,
          taxProfiles,
          inputs: workerInputs.find(input => input.month === month) ?? null,
        });
        if (!built.ok) {
          return;
        }
        auditedPerMonth.set(month, (auditedPerMonth.get(month) ?? 0) + 1);
        const isPayslip = 'engine' in stored;
        const workerMonth = isPayslip
          ? built.workerMonth
          : salaryRowAsWorkerMonth(built.workerMonth, stored);
        // The first month of a worker starts from the history before it; later months continue from
        // the audit's own recalculation. Not after a payslip that leaves out a month which is stored
        // now: the month after it makes up for that, so it starts from the history again.
        const leftOut = leftOutByLatest.get(workerId);
        let ytdBefore: AuditHistoryEntry['ytdBefore'] = null;
        if (!leftOut || leftOut.length) {
          const states = await calculation.ytdStates(
            ownerId,
            [workerId],
            month,
            new Map([[workerId, workerMonth]]),
          );
          const state = states.get(workerId)!;
          if (!leftOut || leftOut.some(missing => state.countedMonths.includes(missing))) {
            ytdBefore = state;
          }
        }
        leftOutByLatest.set(
          workerId,
          isPayslip ? monthsLeftOutBy(stored, worker.start_work_date) : [],
        );
        history.push({
          worker: workerMonth,
          recorded: isPayslip ? recordedPayslipOf(stored) : recordedPayslipOfSalaryRow(stored),
          ytdBefore,
        });
      };

      for (const month of months) {
        const run = await runs.getPayrollRunByMonth(ownerId, month);
        if (run?.status === 'FINALIZED') {
          const rows = await runs.payslipsByRunLoader(ownerId).load(run.id);
          for (const row of rows) {
            await addMonth(month, row.employee_id, payslipOfRow(row));
            onPayslips.add(row.employee_id);
          }
          continue;
        }
        // a month not paid through a payroll run: its salary records, as imported or entered
        const records = await salaries.getSalaryRecordsByMonthLoader.load({ ownerId, month });
        recordsByMonth.set(month, records);
        for (const record of records) {
          await addMonth(month, record.employee_id, record);
        }
      }
      // which payslip makes up for another can be told only from all of the worker's payslips
      const incompleteYtd = await Promise.all(
        [...onPayslips].map(async workerId => {
          const [worker, rows] = await Promise.all([
            workers.load(workerId),
            runs.finalizedPayslipsByWorkerLoader(ownerId).load(workerId),
          ]);
          return worker
            ? incompleteYtdFindings(
                {
                  workerId,
                  startDate: worker.start_work_date,
                  endDate: worker.end_work_date,
                  payslips: rows.map(payslipOfRow),
                },
                months,
              )
            : [];
        }),
      );
      const { checkedMonths, uncheckedMonths } = classifyAuditedMonths(months, auditedPerMonth);
      const findings = [
        ...(history.length ? auditHistory(history) : []),
        ...copiedSalaryMonthFindings(months, recordsByMonth),
        ...incompleteYtd.flat(),
      ];
      return {
        ownerId,
        fromMonth: from,
        toMonth: to,
        rulesVersion: PAYROLL_RULES_VERSION,
        checkedMonths,
        uncheckedMonths,
        findings: findings.map((finding, index) => ({
          ...finding,
          id: `${finding.workerId}:${finding.month}:${finding.code}:${index}`,
        })),
      };
    },
    payrollForm: async (_, { workerId, form, year, month }, { injector }) => {
      const access = injector.get(PayrollAccessProvider);
      const caller = await access.getCaller();
      const ownerId = caller.businessId;
      if (month != null && (month < 1 || month > 12)) {
        throw new GraphQLError('month must be 1 to 12', { extensions: { code: 'BAD_USER_INPUT' } });
      }
      const worker =
        workerId && !EMPLOYER_FORMS.has(form)
          ? ((await injector
              .get(PayrollWorkersProvider)
              .workerByIdLoader(ownerId)
              .load(workerId)) ?? null)
          : null;
      if (workerId && !EMPLOYER_FORMS.has(form) && !worker) {
        throw new GraphQLError(`Worker ${workerId} not found`, {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      assertCanDownloadForm({ caller, form, worker });

      const runs = injector.get(PayrollRunsProvider);
      const employer = await injector.get(PayrollEmployerSettingsProvider).getEmployer(ownerId);
      const finalizedOfWorker = async (w: WorkerRow) =>
        (await runs.finalizedPayslipsByWorkerLoader(ownerId).load(w.business_id)).filter(row =>
          row.month.startsWith(`${year}-`),
        );
      const needMonth = () => {
        if (month == null) {
          throw new GraphQLError(`${form} needs a month`, {
            extensions: { code: 'BAD_USER_INPUT' },
          });
        }
        return toYearMonth(year, month);
      };
      const jobPercentageIn = async (w: WorkerRow, target: YearMonth) => {
        const terms = await injector
          .get(EmployeeFactsProvider)
          .termsByWorkerLoader(ownerId)
          .load(w.business_id);
        const term = pickEffective(terms, target);
        return term ? Number(term.job_percentage) : null;
      };

      let request: PayrollFormRequest;
      let warnings: string[] = [];
      switch (form) {
        case 'PAYSLIP': {
          const target = needMonth();
          const row = (await finalizedOfWorker(worker!)).find(r => r.month === target);
          let payslip: PayslipResult | null = row ? payslipOfRow(row) : null;
          if (!payslip && canReadPayroll(caller)) {
            // a reviewer may print the payslip of a run that is not finalized yet
            const run = await runs.getPayrollRunByMonth(ownerId, target);
            const draft = run
              ? (await runs.payslipsByRunLoader(ownerId).load(run.id)).find(
                  r => r.employee_id === worker!.business_id,
                )
              : undefined;
            payslip = draft ? payslipOfRow(draft) : null;
          }
          if (!payslip) {
            throw new GraphQLError(`No payslip for ${target}`, {
              extensions: { code: 'NOT_FOUND' },
            });
          }
          request = {
            form,
            employer,
            worker: formWorker(worker!, await jobPercentageIn(worker!, target)),
            payslip,
            funds: await payrollFunds(injector),
          };
          break;
        }
        case 'FORM_101': {
          const profiles = await injector
            .get(EmployeeFactsProvider)
            .taxProfilesByWorkerLoader(ownerId)
            .load(worker!.business_id);
          const profile = profiles.find(p => p.tax_year === year) ?? null;
          request = {
            form,
            employer,
            worker: formWorker(worker!),
            year,
            taxProfile: toEngineTaxProfile(profile),
          };
          break;
        }
        case 'FORM_106': {
          const payslips = (await finalizedOfWorker(worker!))
            .map(row => payslipOfRow(row))
            .reverse();
          const [records, taxProfiles] = await Promise.all([
            salaryRecordsOfYear(injector, ownerId, year),
            injector
              .get(EmployeeFactsProvider)
              .taxProfilesByWorkerLoader(ownerId)
              .load(worker!.business_id),
          ]);
          const recordedMonths = recordedMonthsOfWorker({
            worker: worker!,
            year,
            payslips,
            records,
            taxProfiles,
          });
          request = {
            form,
            employer,
            worker: formWorker(worker!),
            year,
            payslips,
            recordedMonths,
            taxProfile: toEngineTaxProfile(taxProfileInMonth(taxProfiles, toYearMonth(year, 12))),
          };
          warnings = form106Warnings({
            year,
            worker: request.worker,
            paid: [...payslips, ...recordedMonths],
          });
          break;
        }
        case 'FORM_102': {
          const target = needMonth();
          const run = await requireRun(injector, ownerId, target);
          const payslips = (await runs.payslipsByRunLoader(ownerId).load(run.id)).map(row =>
            payslipOfRow(row),
          );
          request = { form, employer, month: target, payslips };
          break;
        }
        case 'FORM_126': {
          const found = await form126Workers(injector, ownerId, year);
          warnings = found.warnings;
          request = { form, employer, year, workers: found.workers };
          break;
        }
        default:
          throw new GraphQLError(`Unknown form ${String(form)}`, {
            extensions: { code: 'BAD_USER_INPUT' },
          });
      }

      const content = await renderPayrollForm(request);
      return {
        id: `${form}:${workerId ?? ownerId}:${year}:${month ?? ''}`,
        fileName: formFileName(form, [
          EMPLOYER_FORMS.has(form) ? null : (worker?.national_id ?? null),
          year,
          month ?? null,
        ]),
        mimeType: 'application/pdf',
        encodedContent: Buffer.from(content).toString('base64'),
        warnings,
      };
    },
    payrollForm126File: async (_, { year, report, correction }, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      const employer = await injector.get(PayrollEmployerSettingsProvider).getEmployer(ownerId);
      const found = await form126Workers(injector, ownerId, year, form126LastMonth(report));
      const file = await form126File({
        employer,
        year,
        workers: found.workers,
        report,
        correction,
      });
      return {
        id: `FORM_126_FILE:${ownerId}:${year}:${report}:${correction}`,
        fileName: file.fileName,
        mimeType: file.mimeType,
        encodedContent: Buffer.from(file.content).toString('base64'),
        warnings: found.warnings,
      };
    },
    payrollEmployerSettings: async (_, __, { injector }) => {
      const { ownerId } = await payrollReaderOnly(injector);
      return injector.get(PayrollEmployerSettingsProvider).getSettings(ownerId);
    },
  },
  Mutation: {
    setPayrollMonthInputs: async (_, { workerId, month, input }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      const target = parseYearMonth(month);
      await requireWorker(injector, workerId);
      const run = await injector.get(PayrollRunsProvider).getPayrollRunByMonth(ownerId, target);
      if (run?.status === 'FINALIZED') {
        throw new GraphQLError(`The payroll of ${target} is already finalized`, {
          extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
        });
      }
      return injector.get(MonthInputsProvider).upsertMonthInputs({
        ownerId,
        workerId,
        month: target,
        userId: caller.userId,
        workDays: input.workDays ?? null,
        workHours: input.workHours ?? null,
        vacationDays: input.vacationDays ?? 0,
        sickDays: input.sickDays ?? 0,
        reserveDays: input.reserveDays ?? 0,
        payItems: JSON.stringify(
          (input.payItems ?? []).map(item => ({
            code: item.code,
            label: item.label ?? null,
            amount: item.amount,
            pensionable: item.pensionable ?? false,
            taxable: item.taxable ?? true,
          })),
        ),
        benefitValues: JSON.stringify(
          (input.benefitValues ?? []).map(item => ({
            code: item.code,
            label: item.label ?? null,
            value: item.value,
          })),
        ),
        otherEmployerSalary: input.otherEmployerSalary ?? null,
        otherEmployerTax: input.otherEmployerTax ?? null,
        reserveDutyPay: input.reserveDutyPay ?? null,
        ownerNote: blankToNull(input.ownerNote),
      });
    },
    approveMonthInputs: async (_, { month, workerIds }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      return injector
        .get(MonthInputsProvider)
        .approveMonthInputs(ownerId, parseYearMonth(month), workerIds ?? null, caller.userId);
    },
    createPayrollRun: async (_, { month }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      const target = parseYearMonth(month);
      const calculation = await injector
        .get(PayrollCalculationProvider)
        .calculateMonth(ownerId, target);
      return injector.get(PayrollRunsProvider).storeDraftRun({
        ownerId,
        month: target,
        userId: caller.userId,
        rulesVersion: calculation.rulesVersion,
        totals: { totals: { ...calculation.totals }, skippedWorkers: calculation.skipped },
        payslips: calculation.payslips,
      });
    },
    submitPayrollRunForReview: async (_, { month }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      return injector
        .get(PayrollRunsProvider)
        .transitionRun({ ownerId, month: parseYearMonth(month), caller, to: 'IN_REVIEW' });
    },
    commentOnPayrollRun: async (_, { month, text, workerId }, { injector }) => {
      const { ownerId, caller } = await reviewerOnly(injector);
      const body = text.trim();
      if (!body || body.length > 5000) {
        throw new GraphQLError('A comment must have 1 to 5000 characters', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      if (workerId) {
        await requireWorker(injector, workerId);
      }
      return injector.get(PayrollRunsProvider).addComment(ownerId, parseYearMonth(month), {
        id: randomUUID(),
        authorUserId: caller.userId,
        authorRole: caller.roleId,
        workerId: workerId ?? null,
        text: body,
        createdAt: new Date().toISOString(),
      });
    },
    approvePayrollRun: async (_, { month }, { injector }) => {
      const { ownerId, caller } = await reviewerOnly(injector);
      return injector
        .get(PayrollRunsProvider)
        .transitionRun({ ownerId, month: parseYearMonth(month), caller, to: 'APPROVED' });
    },
    finalizePayrollRun: async (_, { month, chargeId }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      const target = parseYearMonth(month);
      const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
      if (!charge || charge.owner_id !== ownerId) {
        throw new GraphQLError(`Charge ${chargeId} not found`, {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      // Reads run before the transaction opens; the transaction re-reads the run under a lock.
      const run = await requireRun(injector, ownerId, target);
      const preRead = await injector
        .get(PayrollRunsProvider)
        .payslipsByRunLoader(ownerId)
        .load(run.id);
      const contexts = await finalizeContexts(
        injector,
        ownerId,
        target,
        chargeId,
        preRead.map(row => row.employee_id),
      );
      const finalized = await injector.get(PayrollRunsProvider).finalizeRun({
        ownerId,
        month: target,
        chargeId,
        caller,
        buildSalaryRecords: (_run, payslips) =>
          payslips.map(row => {
            const context = contexts.get(row.employee_id);
            if (!context) {
              throw new GraphQLError('The payroll run changed while finalizing; try again', {
                extensions: { code: 'PAYROLL_RUN_CHANGED' },
              });
            }
            return payslipToSalaryRecord(payslipOfRow(row), context);
          }),
      });
      injector.get(SalariesProvider).clearCache();
      await degradeChargesAccountantApproval(injector, [chargeId]);
      // The run is final whatever happens to its files: they can be produced again on demand.
      try {
        await generateRunFiles(injector, { ownerId, run: finalized, userId: caller.userId });
      } catch (error) {
        console.error(`Generating the payroll files of ${target} failed`, error);
      }
      return finalized;
    },
    generatePayrollRunFiles: async (
      _,
      { month, paymentDate, fundsPaymentDate, fundsPaymentReference },
      { injector },
    ) => {
      const { ownerId, caller } = await ownerOnly(injector);
      const target = parseYearMonth(month);
      const run = await requireRun(injector, ownerId, target);
      if (run.status !== 'APPROVED' && run.status !== 'FINALIZED') {
        throw new GraphQLError(
          `The payroll of ${target} must be approved before its files are produced`,
          {
            extensions: { code: 'PAYROLL_RUN_NOT_APPROVED' },
          },
        );
      }
      return generateRunFiles(injector, {
        ownerId,
        run,
        userId: caller.userId,
        paymentDate: paymentDate ?? null,
        fundsPayment: {
          date: fundsPaymentDate,
          reference: fundsPaymentReference?.trim() || null,
        },
      });
    },
    updatePayrollEmployerSettings: async (_, { input }, { injector }) => {
      const { ownerId, caller } = await ownerOnly(injector);
      const digits = (value: string | null | undefined) => {
        const trimmed = value?.replace(/[\s-]/g, '') ?? '';
        return trimmed || null;
      };
      return injector.get(PayrollEmployerSettingsProvider).upsertSettings({
        ownerId,
        userId: caller.userId,
        deductionFileNumber: digits(input.deductionFileNumber),
        nationalInsuranceFileNumber: digits(input.nationalInsuranceFileNumber),
        masavInstitutionCode: digits(input.masavInstitutionCode),
        masavSenderCode: digits(input.masavSenderCode),
        contactFirstName: blankToNull(input.contactFirstName),
        contactLastName: blankToNull(input.contactLastName),
        contactPhone: blankToNull(input.contactPhone),
        contactMobile: blankToNull(input.contactMobile),
        contactEmail: blankToNull(input.contactEmail),
        bankNumber: input.bankNumber ?? null,
        branchNumber: input.branchNumber ?? null,
        accountNumber: digits(input.accountNumber),
      });
    },
  },
  PayrollRun: {
    status: run => run.status as never,
    rulesVersion: run => run.rules_version,
    totals: run => {
      const totals = storedTotals(run).totals as Partial<PayrollTotalsProto>;
      return {
        workerCount: 0,
        gross: 0,
        net: 0,
        netToPay: 0,
        employerCost: 0,
        incomeTax: 0,
        nationalInsuranceEmployee: 0,
        nationalInsuranceEmployer: 0,
        healthInsurance: 0,
        pensionEmployee: 0,
        pensionEmployer: 0,
        severance: 0,
        trainingFundEmployee: 0,
        trainingFundEmployer: 0,
        form102: null,
        ...totals,
      };
    },
    payslips: (run, _, { injector }) => runPayslips(injector, run),
    skippedWorkers: run => storedTotals(run).skippedWorkers,
    comments: run => jsonArray(run.comments),
    previousMonthDiff: async (run, _, { injector }) => {
      const current = (await runPayslips(injector, run)).map(payslip => payslip.result);
      const previous = await injector
        .get(PayrollCalculationProvider)
        .finalizedPayslipsOfMonth(run.owner_id, previousMonth(run.month as YearMonth));
      return diffAgainstPrevious(current, previous);
    },
    charge: async (run, _, { injector }) =>
      run.charge_id
        ? ((await injector.get(ChargesProvider).getChargeByIdLoader.load(run.charge_id)) ?? null)
        : null,
    files: (run, _, { injector }) =>
      injector.get(PayrollRunsProvider).filesByRunLoader(run.owner_id).load(run.id),
    createdAt: run => run.created_at,
    approvedAt: run => run.approved_at,
    finalizedAt: run => run.finalized_at,
  },
  PayrollRunComment: {
    createdAt: comment => new Date(comment.createdAt),
  },
  PayrollPreview: {
    id: preview => `payroll-preview:${preview.ownerId}:${preview.month}`,
    incompletePayslips: () => [],
    unreportedWorkers: async ({ ownerId, month, unreportedWorkerIds }, _, { injector }) => {
      const target = parseYearMonth(month);
      if (target > currentMonth()) {
        return [];
      }
      const isClosedFor = await monthClosedFor(injector, ownerId, target);
      return Promise.all(
        unreportedWorkerIds
          .filter(workerId => !isClosedFor(workerId))
          .map(workerId => requireWorker(injector, workerId)),
      );
    },
  },
  Payslip: {
    workerId: payslip => payslip.result.workerId,
    worker: (payslip, _, { injector }) => requireWorker(injector, payslip.result.workerId),
    month: payslip => payslip.result.month,
    gross: payslip => payslip.result.gross,
    taxableIncome: payslip => payslip.result.taxableIncome,
    insurableIncome: payslip => payslip.result.insurableIncome,
    net: payslip => payslip.result.net,
    netToPay: payslip => payslip.result.netToPay,
    reimbursements: payslip => payslip.result.reimbursements,
    voluntaryDeductions: payslip => payslip.result.voluntaryDeductions,
    employerCost: payslip => payslip.result.employerCost,
    earnings: payslip => payslip.result.earnings ?? [],
    benefits: payslip => payslip.result.benefits ?? [],
    deductions: payslip => payslip.result.deductions ?? [],
    employerContributions: payslip => payslip.result.employerContributions ?? [],
    incomeTax: payslip => payslip.result.incomeTax,
    nationalInsuranceEmployee: payslip => payslip.result.nationalInsuranceEmployee,
    healthInsurance: payslip => payslip.result.healthInsurance,
    nationalInsuranceEmployer: payslip => payslip.result.nationalInsuranceEmployer,
    pensionEmployee: payslip => payslip.result.pensionEmployee,
    pensionEmployer: payslip => payslip.result.pensionEmployer,
    severance: payslip => payslip.result.severance,
    trainingFundEmployee: payslip => payslip.result.trainingFundEmployee,
    trainingFundEmployer: payslip => payslip.result.trainingFundEmployer,
    imputedIncome: payslip => payslip.result.imputedIncome,
    creditPoints: payslip => payslip.result.creditPoints,
    pensionFundId: payslip => payslip.result.pensionFundId,
    trainingFundId: payslip => payslip.result.trainingFundId,
    vacationBalance: payslip => payslip.result.vacationBalance,
    sickBalance: payslip => payslip.result.sickBalance,
    warnings: payslip => payslip.result.warnings ?? [],
    ytd: payslip => payslip.result.ytd,
  },
  PayslipYtd: {
    months: ytd => ytd.payslips,
    nationalInsuranceEmployee: ytd => ytd.nationalInsurance,
    healthInsurance: ytd => ytd.health,
  },
  PayrollEmployerSettings: {
    id: settings => `payroll-employer-settings:${settings.owner_id}`,
    deductionFileNumber: settings => settings.deduction_file_number,
    nationalInsuranceFileNumber: settings => settings.national_insurance_file_number,
    masavInstitutionCode: settings => settings.masav_institution_code,
    masavSenderCode: settings => settings.masav_sender_code,
    contactFirstName: settings => settings.contact_first_name,
    contactLastName: settings => settings.contact_last_name,
    contactPhone: settings => settings.contact_phone,
    contactMobile: settings => settings.contact_mobile,
    contactEmail: settings => settings.contact_email,
    bankNumber: settings => settings.bank_number,
    branchNumber: settings => settings.branch_number,
    accountNumber: settings => settings.account_number,
  },
  PayrollRunFileSkipped: {
    kind: skipped => skipped.kind as never,
  },
  PayrollSkippedWorker: {
    worker: (skipped, _, { injector }) => requireWorker(injector, skipped.workerId),
  },
  PayrollEarlierMonth: {
    workers: ({ workerIds }, _, { injector }) =>
      Promise.all(workerIds.map(workerId => requireWorker(injector, workerId))),
  },
  PayrollWorkerDiff: {
    worker: (diff, _, { injector }) => requireWorker(injector, diff.workerId),
  },
  PayrollMonthInputs: {
    workerId: row => row.employee_id,
    worker: (row, _, { injector }) => requireWorker(injector, row.employee_id),
    status: row => row.status as never,
    workDays: row => numberOrNull(row.work_days),
    workHours: row => numberOrNull(row.work_hours),
    vacationDays: row => Number(row.vacation_days),
    sickDays: row => Number(row.sick_days),
    reserveDays: row => Number(row.reserve_days),
    payItems: row => jsonArray(row.pay_items),
    benefitValues: row => jsonArray(row.benefit_values),
    otherEmployerSalary: row => numberOrNull(row.other_employer_salary),
    otherEmployerTax: row => numberOrNull(row.other_employer_tax),
    reserveDutyPay: row => numberOrNull(row.reserve_duty_pay),
    employeeNote: row => row.employee_note,
    ownerNote: async (row, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      return canReadPayroll(caller) ? row.owner_note : null;
    },
    submittedAt: row => row.submitted_at,
    approvedAt: row => row.approved_at,
  },
  PayrollRunFile: {
    kind: file => file.kind as never,
    fileName: file => file.file_name,
    mimeType: file => file.mime_type,
    fundId: file => file.fund_id,
    documentId: file => file.document_id,
    encodedContent: file => (file.content ? Buffer.from(file.content).toString('base64') : null),
    createdAt: file => file.created_at,
  },
  PayrollAudit: {
    id: audit => `payroll-audit:${audit.ownerId}:${audit.fromMonth}:${audit.toMonth}`,
  },
  PayrollAuditFinding: {
    worker: (finding, _, { injector }) => requireWorker(injector, finding.workerId),
    salaryCharge: async (finding, _, { injector }) => {
      const ownerId = await injector.get(PayrollAccessProvider).getOwnerId();
      const records = await injector
        .get(SalariesProvider)
        .getSalaryRecordsByMonthLoader.load({ ownerId, month: finding.month as YearMonth });
      const chargeId = records.find(record => record.employee_id === finding.workerId)?.charge_id;
      return chargeId
        ? ((await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId)) ?? null)
        : null;
    },
  },
  PayrollReconciliationLine: {
    counterparty: async (line, _, { injector }) =>
      line.counterpartyId
        ? ((await injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(line.counterpartyId)) ?? null)
        : null,
  },
  SalaryCharge: {
    payrollRun: async (charge, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      if (!canReadPayroll(caller)) {
        return null;
      }
      return injector.get(PayrollRunsProvider).runByChargeIdLoader(charge.owner_id).load(charge.id);
    },
    payrollReconciliation: async (charge, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      if (!canReadPayroll(caller)) {
        throw forbidden('Only the business owner or its accountant can see payroll');
      }
      return reconcileChargePayroll(injector, charge);
    },
    calculatedPayroll: async (charge, _, { injector }) => {
      const caller = await injector.get(PayrollAccessProvider).getCaller();
      if (!canReadPayroll(caller)) {
        throw forbidden('Only the business owner or its accountant can see payroll');
      }
      const result = await calculateChargePayroll(injector, charge);
      return {
        month: result.month,
        status: result.status,
        source: result.source,
        reason: result.reason,
        reconciliation: result.reconciliation,
      };
    },
  },
};
