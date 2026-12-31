import type { RowOrigin } from '../shared/ws-protocol.js';
import { businessName, businessOf } from './businesses.js';
import {
  extractAccountIdentifiers,
  type SourceType,
  type ValidatedPayload,
} from './check-accounts.js';
import { dropIgnored } from './filter-payload.js';
import {
  createUploadClient,
  type ScraperUploadResult,
  type UploadClient,
} from './graphql/client.js';
import type { TaskResult } from './task-result.js';
import { getVault } from './vault-store.js';
import type { Business } from './vault.js';

/** Where an account's data goes: the business, and a client that uploads with its key. */
export type Destination = {
  business: { id: string; name: string };
  client: UploadClient;
};

const accountKey = (sourceType: SourceType, accountNumber: string) =>
  `${sourceType}:${accountNumber}`;

/**
 * Which business each account of one run is uploaded to. One per run, shared by its sources.
 *
 * The user chooses the business on the Sources screen. The accounts gate reads that choice and
 * `settle`s it once nothing is left to ask, and it then holds until the run ends: a card uploaded
 * month by month never ends up split between two businesses because it was changed meanwhile.
 */
export class Destinations {
  private readonly serverUrl: string;
  private readonly clients = new Map<string, UploadClient>();
  private readonly settled = new Map<string, Destination>();

  constructor(serverUrl: string) {
    this.serverUrl = serverUrl;
  }

  private destinationOf(business: Business): Destination {
    // By key as well, so a key replaced while the run waits is the one it uploads with.
    const id = `${business.id}:${business.apiKey}`;
    const name = businessName(business);
    let client = this.clients.get(id);
    if (!client) {
      client = createUploadClient(this.serverUrl, business.apiKey, name);
      this.clients.set(id, client);
    }
    return { business: { id: business.id, name }, client };
  }

  /**
   * Where the account would go as the vault stands now, or null while the user has to choose. An
   * account that waits for approval has no business yet; with only one to choose from, that is
   * the one, so Accounter can be asked about the account before it is approved.
   */
  lookup(sourceType: SourceType, accountNumber: string): Destination | null {
    const settled = this.settled.get(accountKey(sourceType, accountNumber));
    if (settled) return settled;
    const vault = getVault();
    const record = vault.accountRecords.find(
      r => r.sourceType === sourceType && r.accountNumber === accountNumber,
    );
    const chosen = record && businessOf(vault, record);
    const only = vault.businesses.length === 1 ? vault.businesses[0] : undefined;
    const business = chosen ?? only;
    return business ? this.destinationOf(business) : null;
  }

  /** Fixes the account's business for the rest of the run. */
  settle(sourceType: SourceType, accountNumber: string): void {
    const destination = this.lookup(sourceType, accountNumber);
    if (destination) this.settled.set(accountKey(sourceType, accountNumber), destination);
  }

  /** The business of an account the gate let through. Throws rather than guess one. */
  of(sourceType: SourceType, accountNumber: string): Destination {
    const destination = this.settled.get(accountKey(sourceType, accountNumber));
    if (!destination) {
      throw new Error(`No Accounter business is set for account ${accountNumber}`);
    }
    return destination;
  }
}

/** One business's part of what a source read. */
export type Part<T> = { destination: Destination; payload: T };

/** Groups items by the business each goes to, in the order the businesses first come up. */
export function groupByDestination<T>(
  items: readonly T[],
  destinationOf: (item: T) => Destination,
): Part<T[]>[] {
  const parts = new Map<string, Part<T[]>>();
  for (const item of items) {
    const destination = destinationOf(item);
    const part = parts.get(destination.business.id);
    if (part) part.payload.push(item);
    else parts.set(destination.business.id, { destination, payload: [item] });
  }
  return [...parts.values()];
}

/**
 * Splits a card source's payload into one per business, each with that business's cards only.
 * Ignored cards are in none of them, so a payload with nothing else gives no parts.
 */
export function splitPayload<T extends ValidatedPayload>(
  sourceType: SourceType,
  payload: T,
  ignored: ReadonlySet<string>,
  destinations: Destinations,
): Part<T>[] {
  const kept = extractAccountIdentifiers(sourceType, payload).filter(id => !ignored.has(id));
  return groupByDestination(kept, id => destinations.of(sourceType, id)).map(
    ({ destination, payload: own }) => {
      const others = kept.filter(id => !own.includes(id));
      return {
        destination,
        payload: dropIgnored(sourceType, payload, new Set([...ignored, ...others])) as T,
      };
    },
  );
}

/** One upload for each part, with its business's own key, to run one after another. */
export function uploadsOf<T>(
  parts: readonly Part<T>[],
  upload: (client: UploadClient, payload: T) => Promise<ScraperUploadResult>,
): (() => Promise<TaskResult>)[] {
  return parts.map(
    ({ destination, payload }) =>
      async () =>
        forBusiness(destination, await upload(destination.client, payload)),
  );
}

/** One upload's result, each row marked with the business it went to and where it came from. */
export function forBusiness(
  { business }: Destination,
  result: ScraperUploadResult,
  origin: RowOrigin = {},
): TaskResult {
  const mark = <R extends object>(row: R) => ({ ...row, ...origin, businessId: business.id });
  return {
    inserted: result.inserted,
    skipped: result.skipped,
    insertedIds: result.insertedIds,
    insertedTransactions: (result.insertedTransactions ?? []).map(mark),
    changedTransactions: (result.changedTransactions ?? []).map(mark),
    businesses: [{ ...business, inserted: result.inserted, skipped: result.skipped }],
  };
}
