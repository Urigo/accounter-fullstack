import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * One ledger record's revenue, in the local currency, as the Profit & Loss report counts it
 * (credit positive, debit negative, VAT excluded).
 */
export type AnnualRevenueRecord = {
  /** Ledger record id */
  id: string;
  chargeId: string;
  /** The customer, or null when the record cannot be attributed to a single one */
  businessId: string | null;
  /** The customer's country code, or null when `businessId` is null */
  country: string | null;
  /** Revenue in the local currency (ILS): the amount that reconciles with the P&L */
  amountLocal: number;
  /** The amount in the ledger record's own currency */
  amountOriginal: number;
  currency: Currency;
  date: TimelessDateString;
  description: string | null;
  reference: string | null;
  /** Revenue in the default foreign currency, once converted (see `withDefaultForeignAmounts`) */
  amountDefaultForeign?: number;
};

export type AttributedRevenueRecord = AnnualRevenueRecord & {
  businessId: string;
  country: string;
};

export type ClientRevenue<T extends AnnualRevenueRecord = AnnualRevenueRecord> = {
  businessId: string;
  country: string;
  amountLocal: number;
  amountDefaultForeign: number;
  records: T[];
};

export type CountryRevenue<T extends AnnualRevenueRecord = AnnualRevenueRecord> = {
  country: string;
  amountLocal: number;
  amountDefaultForeign: number;
  clients: ClientRevenue<T>[];
};

export function isAttributedRevenueRecord<T extends AnnualRevenueRecord>(
  record: T,
): record is T & { businessId: string; country: string } {
  return !!record.businessId && !!record.country;
}

/** Splits records into those with a customer and country, and those without */
export function partitionRevenueRecords<T extends AnnualRevenueRecord>(
  records: readonly T[],
): { attributed: Array<T & { businessId: string; country: string }>; unattributed: T[] } {
  const attributed: Array<T & { businessId: string; country: string }> = [];
  const unattributed: T[] = [];
  for (const record of records) {
    if (isAttributedRevenueRecord(record)) {
      attributed.push(record);
    } else {
      unattributed.push(record);
    }
  }
  return { attributed, unattributed };
}

export function sumRevenueLocal(records: readonly AnnualRevenueRecord[]): number {
  return records.reduce((sum, record) => sum + record.amountLocal, 0);
}

export function sumRevenueDefaultForeign(records: readonly AnnualRevenueRecord[]): number {
  return records.reduce((sum, record) => sum + (record.amountDefaultForeign ?? 0), 0);
}

/**
 * Groups records by customer, in order of first appearance. Records with no customer are left
 * out: use `partitionRevenueRecords` to handle them.
 */
export function groupRevenueByClient<T extends AnnualRevenueRecord>(
  records: readonly T[],
): ClientRevenue<T>[] {
  const clients = new Map<string, ClientRevenue<T>>();
  for (const record of records) {
    if (!isAttributedRevenueRecord(record)) {
      continue;
    }
    const existing = clients.get(record.businessId);
    if (existing) {
      existing.amountLocal += record.amountLocal;
      existing.amountDefaultForeign += record.amountDefaultForeign ?? 0;
      existing.records.push(record);
    } else {
      clients.set(record.businessId, {
        businessId: record.businessId,
        country: record.country,
        amountLocal: record.amountLocal,
        amountDefaultForeign: record.amountDefaultForeign ?? 0,
        records: [record],
      });
    }
  }
  return Array.from(clients.values());
}

/**
 * Groups records by the customer's country (and by customer within it), in order of first
 * appearance. Records with no customer are left out: use `partitionRevenueRecords` to handle them.
 */
export function groupRevenueByCountry<T extends AnnualRevenueRecord>(
  records: readonly T[],
): CountryRevenue<T>[] {
  const countries = new Map<string, CountryRevenue<T>>();
  for (const client of groupRevenueByClient(records)) {
    const existing = countries.get(client.country);
    if (existing) {
      existing.amountLocal += client.amountLocal;
      existing.amountDefaultForeign += client.amountDefaultForeign;
      existing.clients.push(client);
    } else {
      countries.set(client.country, {
        country: client.country,
        amountLocal: client.amountLocal,
        amountDefaultForeign: client.amountDefaultForeign,
        clients: [client],
      });
    }
  }
  return Array.from(countries.values());
}
