import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IFreezeYearEndBalancesQuery,
  IGetYearEndBalancesQuery,
  IGetYearEndBalancesResult,
} from '../types.js';

// Each account's balance on 31 December of the year, as the ledger keeps it: credit minus debit
// in local currency, over every record whose invoice date is on or before that day. All four
// entity slots count (UNION ALL, as in getLedgerBalancesBeforeDate). Zero balances are left out.
// A second freeze of the same year replaces the first.
const freezeYearEndBalances = sql<IFreezeYearEndBalancesQuery>`
  WITH owner_records AS (SELECT *
                         FROM accounter_schema.ledger_records
                         WHERE owner_id = $ownerId!
                           AND invoice_date <= make_date($year!::int, 12, 31)),
       grouped_entities AS (SELECT credit_entity1 AS entity_id, credit_local_amount1 AS amount
                            FROM owner_records
                            UNION ALL
                            SELECT credit_entity2, credit_local_amount2
                            FROM owner_records
                            UNION ALL
                            SELECT debit_entity1, debit_local_amount1 * -1
                            FROM owner_records
                            UNION ALL
                            SELECT debit_entity2, debit_local_amount2 * -1
                            FROM owner_records),
       balances AS (SELECT entity_id, round(sum(amount), 2) AS balance
                    FROM grouped_entities
                    WHERE entity_id IS NOT NULL
                    GROUP BY entity_id)
  INSERT INTO accounter_schema.ledger_year_end_balances (owner_id, year, balances, ledger_lock, captured_at)
  SELECT $ownerId!,
         $year!,
         COALESCE(jsonb_object_agg(entity_id, balance) FILTER (WHERE balance <> 0), '{}'::jsonb),
         $ledgerLock!,
         clock_timestamp()
  FROM balances
  ON CONFLICT (owner_id, year) DO UPDATE
    SET balances    = EXCLUDED.balances,
        ledger_lock = EXCLUDED.ledger_lock,
        captured_at = EXCLUDED.captured_at;
`;

const getYearEndBalances = sql<IGetYearEndBalancesQuery>`
  SELECT owner_id, year, balances, ledger_lock, captured_at
  FROM accounter_schema.ledger_year_end_balances
  WHERE owner_id = $ownerId! AND year = $year!;
`;

type QueryExecutor = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
};

/** The years whose 31 December a move of the ledger lock from `from` to `to` locks. */
export function yearEndsLockedBetween(
  from: TimelessDateString | null,
  to: TimelessDateString,
): number[] {
  const toYear = Number(to.slice(0, 4));
  const lastYear = to.slice(5) === '12-31' ? toYear : toYear - 1;
  if (!from) {
    // A first lock freezes the last year end it covers only: earlier years were never signed off
    // in Accounter, and their balances are already in that year end's.
    return [lastYear];
  }
  const fromYear = Number(from.slice(0, 4));
  const firstYear = from.slice(5) === '12-31' ? fromYear + 1 : fromYear;
  const years: number[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    years.push(year);
  }
  return years;
}

/** Each account's balance on 31 December of a year, from the ledger records or as frozen at lock. */
export type YearEndBalances = Omit<IGetYearEndBalancesResult, 'balances'> & {
  /** entity id to balance (credit minus debit, local currency) */
  balances: Map<string, number>;
};

/**
 * The year-end balances frozen when the ledger lock reaches 31 December. Kept apart from
 * `LedgerProvider` so `AdminContextProvider` can freeze them inside its lock transaction without
 * a DI cycle, like `LedgerRecordsLockProvider`.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LedgerYearEndBalancesProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Freezes each account's balance on 31 December of `year`, replacing an earlier freeze. */
  public async freezeYearEnd(
    {
      ownerId,
      year,
      ledgerLock,
    }: { ownerId: string; year: number; ledgerLock: TimelessDateString },
    executor?: QueryExecutor,
  ): Promise<void> {
    await freezeYearEndBalances.run({ ownerId, year, ledgerLock }, executor ?? this.db);
  }

  /** The balances frozen for 31 December of `year`, or null when that day was never locked. */
  public async getYearEnd({
    ownerId,
    year,
  }: {
    ownerId: string;
    year: number;
  }): Promise<YearEndBalances | null> {
    const [row] = await getYearEndBalances.run({ ownerId, year }, this.db);
    if (!row) {
      return null;
    }
    const balances = new Map<string, number>();
    if (row.balances && typeof row.balances === 'object' && !Array.isArray(row.balances)) {
      for (const [entityId, value] of Object.entries(row.balances)) {
        const balance = Number(value);
        if (Number.isFinite(balance)) {
          balances.set(entityId, balance);
        }
      }
    }
    return { ...row, balances };
  }
}
