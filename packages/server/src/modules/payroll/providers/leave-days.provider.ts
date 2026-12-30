import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteLeaveDayQuery,
  IGetLeaveDaysByWorkerIdsQuery,
  IGetLeaveDaysByWorkerIdsResult,
  IUpsertLeaveDaysQuery,
} from '../types.js';

const getLeaveDaysByWorkerIds = sql<IGetLeaveDaysByWorkerIdsQuery>`
  SELECT *
  FROM accounter_schema.payroll_leave_days
  WHERE employee_id IN $$workerIds
    AND owner_id = $ownerId!
  ORDER BY date;`;

/** One row per date; logging a date again replaces its kind, portion and note. */
const upsertLeaveDays = sql<IUpsertLeaveDaysQuery>`
  INSERT INTO accounter_schema.payroll_leave_days (
    owner_id, employee_id, date, kind, portion, note, created_by
  )
  SELECT $ownerId!, $workerId!, day, $kind!, $portion!, $note, $userId!
  FROM unnest($dates!::date[]) AS day
  ON CONFLICT (employee_id, date) DO UPDATE SET
    kind = excluded.kind,
    portion = excluded.portion,
    note = excluded.note
  WHERE payroll_leave_days.owner_id = $ownerId!
  RETURNING *;`;

const deleteLeaveDay = sql<IDeleteLeaveDayQuery>`
  DELETE FROM accounter_schema.payroll_leave_days
  WHERE id = $id!
    AND owner_id = $ownerId!
    AND employee_id = $workerId!
  RETURNING *;`;

export type LeaveDayRow = IGetLeaveDaysByWorkerIdsResult;

/** Days an employee logs one at a time: vacation, sick or reserve duty, whole or half. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LeaveDaysProvider {
  constructor(private db: TenantAwareDBClient) {}

  private loaders = new Map<string, DataLoader<string, LeaveDayRow[]>>();

  /** A worker's logged days, oldest first. */
  public leaveDaysByWorkerLoader(ownerId: string) {
    let loader = this.loaders.get(ownerId);
    if (!loader) {
      loader = new DataLoader(async (workerIds: readonly string[]) => {
        const rows = await getLeaveDaysByWorkerIds.run({ workerIds, ownerId }, this.db);
        return workerIds.map(id => rows.filter(row => row.employee_id === id));
      });
      this.loaders.set(ownerId, loader);
    }
    return loader;
  }

  public async logLeaveDays(params: {
    ownerId: string;
    workerId: string;
    dates: readonly string[];
    kind: string;
    portion: number;
    note: string | null;
    userId: string;
  }) {
    const rows = await upsertLeaveDays.run(
      { ...params, dates: [...params.dates] as TimelessDateString[] },
      this.db,
    );
    this.clearCache();
    return rows;
  }

  public async deleteLeaveDay(params: { id: string; ownerId: string; workerId: string }) {
    const [row] = await deleteLeaveDay.run(params, this.db);
    this.clearCache();
    return row ?? null;
  }

  public clearCache() {
    this.loaders.clear();
  }
}
