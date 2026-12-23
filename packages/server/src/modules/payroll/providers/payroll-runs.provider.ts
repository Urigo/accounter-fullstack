import { randomUUID } from 'node:crypto';
import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type { SalaryRecordFromPayslip } from '../helpers/finalize-mapping.helper.js';
import { assertRunTransition, type PayrollCaller } from '../helpers/payroll-access.helper.js';
import type { PayslipResult, YtdState } from '../helpers/payroll-engine.js';
import type {
  IAddPayrollRunCommentQuery,
  IDeleteGeneratedRunFilesQuery,
  IDeleteRunPayslipsQuery,
  IGetFinalizedPayslipsByWorkerIdsQuery,
  IGetFinalizedPayslipsByWorkerIdsResult,
  IGetPayrollRunByMonthForUpdateQuery,
  IGetPayrollRunByMonthQuery,
  IGetPayrollRunFilesByRunIdsQuery,
  IGetPayrollRunFilesByRunIdsResult,
  IGetPayrollRunsByChargeIdsQuery,
  IGetPayrollRunsQuery,
  IGetPayrollRunsResult,
  IGetPayslipsByRunIdsQuery,
  IGetPayslipsByRunIdsResult,
  IGetSalaryMonthsByWorkerIdsQuery,
  IInsertRunFilesQuery,
  IInsertRunPayslipsQuery,
  ISetPayrollRunStatusQuery,
  IUpsertDraftPayrollRunQuery,
} from '../types.js';

const getPayrollRuns = sql<IGetPayrollRunsQuery>`
  SELECT *
  FROM accounter_schema.payroll_runs
  WHERE owner_id = $ownerId!
    AND ($year::text IS NULL OR month LIKE $year::text || '-%')
  ORDER BY month DESC;`;

const getPayrollRunByMonth = sql<IGetPayrollRunByMonthQuery>`
  SELECT *
  FROM accounter_schema.payroll_runs
  WHERE owner_id = $ownerId!
    AND month = $month!;`;

const getPayrollRunByMonthForUpdate = sql<IGetPayrollRunByMonthForUpdateQuery>`
  SELECT *
  FROM accounter_schema.payroll_runs
  WHERE owner_id = $ownerId!
    AND month = $month!
  FOR UPDATE;`;

const getPayrollRunsByChargeIds = sql<IGetPayrollRunsByChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.payroll_runs
  WHERE charge_id IN $$chargeIds
    AND owner_id = $ownerId;`;

const upsertDraftPayrollRun = sql<IUpsertDraftPayrollRunQuery>`
  INSERT INTO accounter_schema.payroll_runs (owner_id, month, status, totals, rules_version, created_by)
  VALUES ($ownerId!, $month!, 'DRAFT', $totals!::jsonb, $rulesVersion, $userId)
  ON CONFLICT (owner_id, month) DO UPDATE SET
    status = 'DRAFT',
    totals = excluded.totals,
    rules_version = excluded.rules_version,
    approved_by = NULL,
    approved_at = NULL
  WHERE payroll_runs.status <> 'FINALIZED'
  RETURNING *;`;

const setPayrollRunStatus = sql<ISetPayrollRunStatusQuery>`
  UPDATE accounter_schema.payroll_runs
  SET
    status = $status!,
    approved_by = CASE WHEN $status! = 'APPROVED' THEN $userId ELSE approved_by END,
    approved_at = CASE WHEN $status! = 'APPROVED' THEN now() ELSE approved_at END,
    finalized_by = CASE WHEN $status! = 'FINALIZED' THEN $userId ELSE finalized_by END,
    finalized_at = CASE WHEN $status! = 'FINALIZED' THEN now() ELSE finalized_at END,
    charge_id = coalesce($chargeId, charge_id)
  WHERE id = $runId!
    AND owner_id = $ownerId!
  RETURNING *;`;

const addPayrollRunComment = sql<IAddPayrollRunCommentQuery>`
  UPDATE accounter_schema.payroll_runs
  SET comments = comments || $comment!::jsonb
  WHERE owner_id = $ownerId!
    AND month = $month!
  RETURNING *;`;

const deleteRunPayslips = sql<IDeleteRunPayslipsQuery>`
  DELETE FROM accounter_schema.payslips
  WHERE run_id = $runId!
    AND owner_id = $ownerId!;`;

const insertRunPayslips = sql<IInsertRunPayslipsQuery>`
  INSERT INTO accounter_schema.payslips (
    owner_id, run_id, employee_id, month, gross, net, employer_cost, result, ytd, created_by
  )
  SELECT $ownerId!, $runId!, p.employee_id, p.month, p.gross, p.net, p.employer_cost, p.result, p.ytd, $userId
  FROM jsonb_to_recordset($payslips!::jsonb) AS p(
    employee_id uuid, month text, gross numeric, net numeric, employer_cost numeric, result jsonb, ytd jsonb
  )
  RETURNING id;`;

const getPayslipsByRunIds = sql<IGetPayslipsByRunIdsQuery>`
  SELECT *
  FROM accounter_schema.payslips
  WHERE run_id IN $$runIds
    AND owner_id = $ownerId
  ORDER BY month, employee_id;`;

/** Payslips of finalized runs only: the payroll history. */
const getFinalizedPayslipsByWorkerIds = sql<IGetFinalizedPayslipsByWorkerIdsQuery>`
  SELECT p.*
  FROM accounter_schema.payslips p
  JOIN accounter_schema.payroll_runs r ON r.id = p.run_id
  WHERE p.employee_id IN $$workerIds
    AND p.owner_id = $ownerId
    AND r.status = 'FINALIZED'
  ORDER BY p.month DESC;`;

/** The months a worker has salary records in, whoever wrote them: a run, an import or by hand. */
const getSalaryMonthsByWorkerIds = sql<IGetSalaryMonthsByWorkerIdsQuery>`
  SELECT DISTINCT s.employee_id, s.month
  FROM accounter_schema.salaries s
  WHERE s.employee_id IN $$workerIds
    AND s.owner_id = $ownerId
  ORDER BY s.month;`;

const getPayrollRunFilesByRunIds = sql<IGetPayrollRunFilesByRunIdsQuery>`
  SELECT *
  FROM accounter_schema.payroll_run_files
  WHERE run_id IN $$runIds
    AND owner_id = $ownerId
  ORDER BY created_at DESC;`;

/** Generated files of a run are replaced as a whole; files of kind OTHER are kept. */
const deleteGeneratedRunFiles = sql<IDeleteGeneratedRunFilesQuery>`
  DELETE FROM accounter_schema.payroll_run_files
  WHERE run_id = $runId!
    AND owner_id = $ownerId!
    AND kind <> 'OTHER';`;

const insertRunFiles = sql<IInsertRunFilesQuery>`
  INSERT INTO accounter_schema.payroll_run_files (
    owner_id, run_id, kind, file_name, mime_type, content, fund_id, created_by
  )
  SELECT $ownerId!, $runId!, f.kind, f.file_name, f.mime_type, decode(f.content, 'base64'), f.fund_id, $userId
  FROM jsonb_to_recordset($files!::jsonb) AS f(
    kind text, file_name text, mime_type text, content text, fund_id uuid
  )
  RETURNING *;`;

export type PayrollRunRow = IGetPayrollRunsResult;
export type PayslipRow = IGetPayslipsByRunIdsResult;
export type FinalizedPayslipRow = IGetFinalizedPayslipsByWorkerIdsResult;
export type PayrollRunFileRow = IGetPayrollRunFilesByRunIdsResult;

export interface StoredRunComment {
  id: string;
  authorUserId: string | null;
  authorRole: string | null;
  workerId: string | null;
  text: string;
  createdAt: string;
}

/** What `payroll_runs.totals` holds. */
export interface StoredRunTotals {
  totals: Record<string, unknown>;
  skippedWorkers: { workerId: string; reason: string }[];
}

function translateSalaryInsertError(error: unknown): unknown {
  const code = (error as { code?: string })?.code;
  if (code === '23505') {
    return new GraphQLError(
      'A worker of this run already has a salary record for the month; remove it before finalizing',
      { extensions: { code: 'PAYROLL_SALARY_RECORD_EXISTS' } },
    );
  }
  if (code === '23503') {
    return new GraphQLError('The salary charge, a worker or a fund of this run does not exist', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return error;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PayrollRunsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private salariesProvider: SalariesProvider,
  ) {}

  public getPayrollRuns(ownerId: string, year: number | null) {
    return getPayrollRuns.run({ ownerId, year: year === null ? null : String(year) }, this.db);
  }

  public async getPayrollRunByMonth(ownerId: string, month: string): Promise<PayrollRunRow | null> {
    const [row] = await getPayrollRunByMonth.run({ ownerId, month }, this.db);
    return row ?? null;
  }

  private loaders = new Map<string, DataLoader<string, unknown>>();

  private loaderFor<V>(key: string, batch: (keys: readonly string[]) => Promise<V[]>) {
    let loader = this.loaders.get(key) as DataLoader<string, V> | undefined;
    if (!loader) {
      loader = new DataLoader(batch);
      this.loaders.set(key, loader as DataLoader<string, unknown>);
    }
    return loader;
  }

  public runByChargeIdLoader(ownerId: string) {
    return this.loaderFor<PayrollRunRow | null>(`charge|${ownerId}`, async chargeIds => {
      const rows = await getPayrollRunsByChargeIds.run({ chargeIds, ownerId }, this.db);
      return findByKeys(chargeIds, rows, row => row.charge_id).map(row => row ?? null);
    });
  }

  public payslipsByRunLoader(ownerId: string) {
    return this.loaderFor<PayslipRow[]>(`payslips|${ownerId}`, async runIds => {
      const rows = await getPayslipsByRunIds.run({ runIds, ownerId }, this.db);
      return filterByKeys(runIds, rows, row => row.run_id);
    });
  }

  /** Finalized payslips of a worker, newest month first. */
  public finalizedPayslipsByWorkerLoader(ownerId: string) {
    return this.loaderFor<FinalizedPayslipRow[]>(`finalized|${ownerId}`, async workerIds => {
      const rows = await getFinalizedPayslipsByWorkerIds.run({ workerIds, ownerId }, this.db);
      return filterByKeys(workerIds, rows, row => row.employee_id);
    });
  }

  /** Months in which a worker has salary records (owner-scoped), as `YYYY-MM`. */
  public salaryMonthsByWorkerLoader(ownerId: string) {
    return this.loaderFor<string[]>(`salary-months|${ownerId}`, async workerIds => {
      const rows = await getSalaryMonthsByWorkerIds.run({ workerIds, ownerId }, this.db);
      return filterByKeys(workerIds, rows, row => row.employee_id).map(workerRows =>
        workerRows.map(row => row.month),
      );
    });
  }

  public filesByRunLoader(ownerId: string) {
    return this.loaderFor<PayrollRunFileRow[]>(`files|${ownerId}`, async runIds => {
      const rows = await getPayrollRunFilesByRunIds.run({ runIds, ownerId }, this.db);
      return filterByKeys(runIds, rows, row => row.run_id);
    });
  }

  /**
   * Stores a calculated month as a draft run, replacing the payslips of a run of the month that
   * is not finalized. One transaction: a failure leaves the previous draft as it was.
   */
  public async storeDraftRun(params: {
    ownerId: string;
    month: string;
    userId: string | null;
    rulesVersion: string;
    totals: StoredRunTotals;
    payslips: PayslipResult[];
  }): Promise<PayrollRunRow> {
    const { ownerId, month, userId } = params;
    const run = await this.db.transaction(async client => {
      const [stored] = await upsertDraftPayrollRun.run(
        {
          ownerId,
          month,
          userId,
          rulesVersion: params.rulesVersion,
          totals: JSON.stringify(params.totals),
        },
        client,
      );
      if (!stored) {
        throw new GraphQLError(`The payroll of ${month} is already finalized`, {
          extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
        });
      }
      await deleteRunPayslips.run({ runId: stored.id, ownerId }, client);
      if (params.payslips.length) {
        await insertRunPayslips.run(
          {
            ownerId,
            runId: stored.id,
            userId,
            payslips: JSON.stringify(
              params.payslips.map(payslip => ({
                employee_id: payslip.workerId,
                month: payslip.month,
                gross: payslip.gross,
                net: payslip.net,
                employer_cost: payslip.employerCost,
                result: payslip,
                ytd: payslip.ytd,
              })),
            ),
          },
          client,
        );
      }
      return stored;
    });
    this.clearCache();
    return run;
  }

  /** Moves a run to IN_REVIEW or APPROVED, checking who may and from which status. */
  public async transitionRun(params: {
    ownerId: string;
    month: string;
    caller: PayrollCaller;
    to: 'IN_REVIEW' | 'APPROVED';
  }): Promise<PayrollRunRow> {
    const run = await this.db.transaction(async client => {
      const current = await this.lockRun(client, params.ownerId, params.month);
      assertRunTransition({ caller: params.caller, from: current.status, to: params.to });
      const [updated] = await setPayrollRunStatus.run(
        {
          runId: current.id,
          ownerId: params.ownerId,
          status: params.to,
          userId: params.caller.userId,
          chargeId: null,
        },
        client,
      );
      return updated;
    });
    this.clearCache();
    return run;
  }

  /**
   * Finalizes an approved run: writes its salary records to the charge and marks it FINALIZED,
   * in one transaction. The run row is locked first, so two finalizations cannot both pass the
   * status check; the salary records' primary key (month, employee) refuses a second record.
   */
  public async finalizeRun(params: {
    ownerId: string;
    month: string;
    chargeId: string;
    caller: PayrollCaller;
    buildSalaryRecords: (run: PayrollRunRow, payslips: PayslipRow[]) => SalaryRecordFromPayslip[];
  }): Promise<PayrollRunRow> {
    const run = await this.db.transaction(async client => {
      const current = await this.lockRun(client, params.ownerId, params.month);
      assertRunTransition({ caller: params.caller, from: current.status, to: 'FINALIZED' });
      const payslips = await getPayslipsByRunIds.run(
        { runIds: [current.id], ownerId: params.ownerId },
        client,
      );
      if (!payslips.length) {
        throw new GraphQLError('The payroll run has no payslips', {
          extensions: { code: 'PAYROLL_RUN_EMPTY' },
        });
      }
      const records = params.buildSalaryRecords(current, payslips);
      try {
        await this.salariesProvider.insertSalaryRecords({ salaryRecords: records }, client);
      } catch (error) {
        throw translateSalaryInsertError(error);
      }
      const [updated] = await setPayrollRunStatus.run(
        {
          runId: current.id,
          ownerId: params.ownerId,
          status: 'FINALIZED',
          userId: params.caller.userId,
          chargeId: params.chargeId,
        },
        client,
      );
      return updated;
    });
    this.clearCache();
    return run;
  }

  /**
   * Finalizes a month's payroll onto a salary charge without a person moving the run through
   * review: the caller has already checked that the payslips pay exactly what the charge paid.
   * With `calculated`, the month's run (created when there is none) takes these payslips; a run
   * that is not finalized is replaced. Without it, the month's run must be APPROVED and keeps its
   * own payslips. One transaction, with the run row locked: a run finalized meanwhile fails it.
   */
  public async finalizeAutomatically(params: {
    ownerId: string;
    month: string;
    chargeId: string;
    calculated: {
      rulesVersion: string;
      totals: StoredRunTotals;
      payslips: PayslipResult[];
    } | null;
    comment: string;
    buildSalaryRecords: (payslips: PayslipRow[]) => SalaryRecordFromPayslip[];
  }): Promise<PayrollRunRow> {
    const { ownerId, month } = params;
    const run = await this.db.transaction(async client => {
      let current: PayrollRunRow;
      if (params.calculated) {
        const [stored] = await upsertDraftPayrollRun.run(
          {
            ownerId,
            month,
            userId: null,
            rulesVersion: params.calculated.rulesVersion,
            totals: JSON.stringify(params.calculated.totals),
          },
          client,
        );
        if (!stored) {
          throw new GraphQLError(`The payroll of ${month} is already finalized`, {
            extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
          });
        }
        current = await this.lockRun(client, ownerId, month);
        await deleteRunPayslips.run({ runId: current.id, ownerId }, client);
        await insertRunPayslips.run(
          {
            ownerId,
            runId: current.id,
            userId: null,
            payslips: JSON.stringify(
              params.calculated.payslips.map(payslip => ({
                employee_id: payslip.workerId,
                month: payslip.month,
                gross: payslip.gross,
                net: payslip.net,
                employer_cost: payslip.employerCost,
                result: payslip,
                ytd: payslip.ytd,
              })),
            ),
          },
          client,
        );
      } else {
        current = await this.lockRun(client, ownerId, month);
        if (current.status !== 'APPROVED') {
          throw new GraphQLError(`The payroll run of ${month} is ${current.status}, not APPROVED`, {
            extensions: { code: 'PAYROLL_RUN_INVALID_STATUS' },
          });
        }
      }
      const payslips = await getPayslipsByRunIds.run({ runIds: [current.id], ownerId }, client);
      if (!payslips.length) {
        throw new GraphQLError('The payroll run has no payslips', {
          extensions: { code: 'PAYROLL_RUN_EMPTY' },
        });
      }
      try {
        await this.salariesProvider.insertSalaryRecords(
          { salaryRecords: params.buildSalaryRecords(payslips) },
          client,
        );
      } catch (error) {
        throw translateSalaryInsertError(error);
      }
      await setPayrollRunStatus.run(
        {
          runId: current.id,
          ownerId,
          status: 'FINALIZED',
          userId: null,
          chargeId: params.chargeId,
        },
        client,
      );
      const comment: StoredRunComment = {
        id: randomUUID(),
        authorUserId: null,
        authorRole: 'SYSTEM',
        workerId: null,
        text: params.comment,
        createdAt: new Date().toISOString(),
      };
      const [updated] = await addPayrollRunComment.run(
        { ownerId, month, comment: JSON.stringify([comment]) },
        client,
      );
      return updated;
    });
    this.clearCache();
    return run;
  }

  /** Replaces the generated files of a run, in one transaction. */
  public async replaceRunFiles(params: {
    ownerId: string;
    runId: string;
    userId: string | null;
    files: readonly {
      kind: string;
      fileName: string;
      mimeType: string;
      content: Uint8Array;
      fundId: string | null;
    }[];
  }): Promise<PayrollRunFileRow[]> {
    const { ownerId, runId, userId } = params;
    const rows = await this.db.transaction(async client => {
      await deleteGeneratedRunFiles.run({ runId, ownerId }, client);
      if (!params.files.length) {
        return [];
      }
      return insertRunFiles.run(
        {
          ownerId,
          runId,
          userId,
          files: JSON.stringify(
            params.files.map(file => ({
              kind: file.kind,
              file_name: file.fileName,
              mime_type: file.mimeType,
              content: Buffer.from(file.content).toString('base64'),
              fund_id: file.fundId,
            })),
          ),
        },
        client,
      );
    });
    this.clearCache();
    return rows;
  }

  public async addComment(ownerId: string, month: string, comment: StoredRunComment) {
    const [run] = await addPayrollRunComment.run(
      { ownerId, month, comment: JSON.stringify([comment]) },
      this.db,
    );
    if (!run) {
      throw noRun(month);
    }
    this.clearCache();
    return run;
  }

  private async lockRun(client: PoolClient, ownerId: string, month: string) {
    const [run] = await getPayrollRunByMonthForUpdate.run({ ownerId, month }, client);
    if (!run) {
      throw noRun(month);
    }
    return run;
  }

  public clearCache() {
    for (const loader of this.loaders.values()) {
      loader.clearAll();
    }
  }
}

function noRun(month: string) {
  return new GraphQLError(`There is no payroll run for ${month}; create one first`, {
    extensions: { code: 'PAYROLL_RUN_NOT_FOUND' },
  });
}

/** The payslip and year-to-date state a stored row holds. */
export function payslipOfRow(row: { result: unknown }): PayslipResult {
  return row.result as PayslipResult;
}

export function ytdOfRow(row: { ytd: unknown }): YtdState {
  return row.ytd as YtdState;
}
