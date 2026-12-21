import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  securityEventDateProblems,
  securityExecutionEventDate,
  type EventDateCheckExecution,
  type ExternalDayEndPrice,
  type SecurityEventDate,
  type SecurityEventDateOverride,
} from '../helpers/security-event-date.helper.js';
import type {
  IDeleteSecurityEventDateOverrideQuery,
  IGetSecurityEventDateOverridesQuery,
  IGetSecurityExecutionDatesQuery,
  IUpsertSecurityEventDateOverrideQuery,
} from '../types.js';
import { SecurityBusinessesProvider } from './security-businesses.provider.js';
import { SecurityEodPricesProvider } from './security-eod-prices.provider.js';

/** Tenant scoping is row level security, as on the other securities tables */
const getSecurityEventDateOverrides = sql<IGetSecurityEventDateOverridesQuery>`
  SELECT execution_id, owner_id, event_date, note, updated_at
  FROM accounter_schema.security_execution_event_date_overrides
  WHERE execution_id IN $$executionIds;`;

const getSecurityExecutionDates = sql<IGetSecurityExecutionDatesQuery>`
  SELECT id, owner_id, trade_type, payment_type, trade_date, value_date, payment_date
  FROM accounter_schema.poalim_securities_transactions
  WHERE id = $executionId!;`;

const upsertSecurityEventDateOverride = sql<IUpsertSecurityEventDateOverrideQuery>`
  INSERT INTO accounter_schema.security_execution_event_date_overrides (execution_id, owner_id, event_date, note)
  VALUES ($executionId!, $ownerId!, $eventDate!, $note!)
  ON CONFLICT (execution_id) DO UPDATE
  SET event_date = EXCLUDED.event_date,
    note = EXCLUDED.note,
    updated_at = now()
  RETURNING execution_id, owner_id, event_date, note, updated_at;`;

const deleteSecurityEventDateOverride = sql<IDeleteSecurityEventDateOverrideQuery>`
  DELETE FROM accounter_schema.security_execution_event_date_overrides
  WHERE execution_id = $executionId!
  RETURNING execution_id;`;

/**
 * The date each securities execution is priced at (see `security-event-date.helper.ts`), with the
 * corrected dates entered by hand, which are stored apart from the scraped rows.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityEventDatesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private securityBusinessesProvider: SecurityBusinessesProvider,
    private securityEodPricesProvider: SecurityEodPricesProvider,
  ) {}

  private async batchOverrides(
    executionIds: readonly string[],
  ): Promise<Array<SecurityEventDateOverride | null>> {
    const rows = await getSecurityEventDateOverrides.run(
      { executionIds: [...new Set(executionIds)] },
      this.db,
    );
    const byId = new Map(
      rows.map(row => [row.execution_id, { eventDate: row.event_date, note: row.note }]),
    );
    return executionIds.map(id => byId.get(id) ?? null);
  }

  /** The corrected event date entered for an execution, or null when there is none */
  public overrideByExecutionIdLoader = new DataLoader((executionIds: readonly string[]) =>
    this.batchOverrides(executionIds),
  );

  /** The date an execution is priced at: its override when there is one */
  public async getEventDate(
    execution: Parameters<typeof securityExecutionEventDate>[0] & { id: string },
  ): Promise<SecurityEventDate> {
    const override = await this.overrideByExecutionIdLoader.load(execution.id);
    return securityExecutionEventDate(execution, override);
  }

  /**
   * Why an execution's event date may need the accountant's review (`securityEventDateProblems`),
   * comparing a trade's price with the security's EODHD day-end price on its trade date. A price
   * that cannot be found or fetched leaves that check out.
   */
  public async getEventDateProblems(
    ownerId: string,
    execution: EventDateCheckExecution & { id: string },
  ): Promise<string[]> {
    const eventDate = await this.getEventDate(execution);
    // a date set by hand has been reviewed: nothing is checked, so no price is needed
    if (eventDate.source === 'OVERRIDE') {
      return [];
    }
    let dayEndPrice: ExternalDayEndPrice | null = null;
    if (Number(execution.trade_price) > 0) {
      try {
        const securityBusiness =
          await this.securityBusinessesProvider.getSecurityBusinessOfExecution(ownerId, execution);
        if (securityBusiness) {
          dayEndPrice = await this.securityEodPricesProvider.eodPriceLoader.load({
            securityBusinessId: securityBusiness.id,
            date: execution.trade_date,
          });
        }
      } catch {
        dayEndPrice = null;
      }
    }
    return securityEventDateProblems(execution, eventDate, dayEndPrice);
  }

  /**
   * What an execution's event date is read from, and its owner; null when it is not found in the
   * request's scope
   */
  public async getExecutionDates(executionId: string) {
    const [row] = await getSecurityExecutionDates.run({ executionId }, this.db);
    return row ?? null;
  }

  /** Sets an execution's corrected event date, replacing the one already there */
  public async setOverride(params: {
    executionId: string;
    eventDate: TimelessDateString;
    note: string;
  }): Promise<SecurityEventDateOverride> {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const [row] = await upsertSecurityEventDateOverride.run({ ...params, ownerId }, this.db);
    this.overrideByExecutionIdLoader.clear(params.executionId);
    return { eventDate: row!.event_date, note: row!.note };
  }

  /** Removes an execution's corrected event date; whether there was one */
  public async clearOverride(executionId: string): Promise<boolean> {
    const rows = await deleteSecurityEventDateOverride.run({ executionId }, this.db);
    this.overrideByExecutionIdLoader.clear(executionId);
    return rows.length > 0;
  }
}
