import type { Client } from 'pg';

/**
 * Seed FIAT exchange rates for demo data.
 *
 * Inserts or updates today's rates of a few currencies to ILS in `fiat_exchange_rates` (one row per
 * date and currency). Uses ON CONFLICT to ensure idempotent seeding.
 *
 * Rates seeded:
 * - USD: 3.5 ILS
 * - EUR: 4.0 ILS
 * - GBP: 4.5 ILS
 */
export async function seedExchangeRates(client: Client): Promise<void> {
  await client.query(
    `INSERT INTO accounter_schema.fiat_exchange_rates (exchange_date, currency, rate, source)
     VALUES (CURRENT_DATE, 'USD', 3.5, 'LEGACY'), (CURRENT_DATE, 'EUR', 4.0, 'LEGACY'),
       (CURRENT_DATE, 'GBP', 4.5, 'LEGACY')
     ON CONFLICT (exchange_date, currency)
     DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, updated_at = now()`,
  );
}
