import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
  IBatchUpdateChargesParams,
  IDeleteChargesByIdsParams,
  IDeleteChargesByIdsResult,
  IGenerateChargeParams,
  IGetChargesByFiltersParams,
  IGetChargesByFiltersResult,
  IGetSimilarChargesParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
} from '../types.js';
import * as rows from './charge-rows.query.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery } from './charges-by-filters.query.js';
import { runQuery, type Queryable } from './charges.entities.js';
import { similarChargesQuery } from './similar-charges.query.js';

export type ChargeRequiredWrapper<
  T extends {
    id: unknown;
    owner_id: unknown;
    is_property: unknown;
    accountant_status: unknown;
    updated_at: unknown;
    created_at: unknown;
    documents_optional_flag: unknown;
    optional_vat: unknown;
  },
> = Omit<
  T,
  | 'id'
  | 'owner_id'
  | 'is_property'
  | 'accountant_status'
  | 'updated_at'
  | 'created_at'
  | 'documents_optional_flag'
  | 'optional_vat'
> & {
  id: NonNullable<T['id']>;
  owner_id: NonNullable<T['owner_id']>;
  is_property: NonNullable<T['is_property']>;
  accountant_status: NonNullable<T['accountant_status']>;
  updated_at: NonNullable<T['updated_at']>;
  created_at: NonNullable<T['created_at']>;
  documents_optional_flag: NonNullable<T['documents_optional_flag']>;
  optional_vat: NonNullable<T['optional_vat']>;
};

/**
 * Collapses a search string that is empty once trimmed to `null`.
 *
 * An empty string is not `NULL` in SQL, so it survives the `IS NOT NULL` guards and
 * degrades to `ILIKE '%%'`, which matches every non-null column. On the exclusion side
 * that drops nearly every charge; on the positive side it drops the opposite set --
 * charges whose description is `NULL` -- because they fail the `ILIKE` the others pass.
 * Either way the caller meant "no text predicate", so normalize it away.
 */
export function normalizeSearchText(text?: string | null | void): string | null {
  const trimmed = text?.trim().toLowerCase();
  return trimmed || null;
}

/**
 * The amount-matching branches compare against `amount::TEXT`, so a search term with
 * no digit in it cannot match one and only costs a scan. Thousands separators are
 * stripped so both "1,234.56" and "1234.56" match the plain stored value.
 */
export function toNumericSearchText(text: string | null): string | null {
  return text && /\d/.test(text) ? text.replaceAll(',', '') : null;
}

/** The list, or `null` (no filter) when it is missing or empty. */
const nonEmpty = <T>(values?: readonly T[] | null | void) => (values?.length ? [...values] : null);
/** The list, or `null` (no filter) when it holds no id: nulls and empty strings don't count. */
const withIds = <T>(values?: readonly T[] | null | void) =>
  values?.some(Boolean) ? [...values] : null;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private auth: ChargesAuthorizationProvider,
  ) {}

  private async batchChargesByIds(chargeIds: readonly string[]) {
    const charges = await runQuery(this.db, rows.chargesByIds(chargeIds));
    return chargeIds.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const charges = await runQuery(this.db, rows.chargesByTransactionIds(transactionIds));
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    const charges = await runQuery(this.db, rows.chargesMissingRequiredInfo());
    return charges.map(c => {
      this.getChargeByIdLoader.prime(c.id, c);
      return c;
    });
  }

  public async updateCharge(params: IUpdateChargeParams) {
    await this.auth.canWriteCharge();

    if (params.chargeId) {
      this.invalidateCharge(params.chargeId);
    }
    const [newCharge] = await runQuery(this.db, rows.updateCharge(params));
    if (newCharge) {
      this.invalidateCharge(newCharge.id);
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public async batchUpdateCharges(params: IBatchUpdateChargesParams) {
    await this.auth.canWriteCharge();

    params.chargeIds.map(chargeId => {
      if (chargeId) {
        this.invalidateCharge(chargeId);
      }
    });
    const charges = await runQuery(this.db, rows.batchUpdateCharges(params));
    charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
    return charges;
  }

  /**
   * Sets each listed charge's own description and/or type. `chargeIds`, `userDescriptions` and
   * `types` are parallel arrays; a null entry leaves that field as it is. Returns the charges that
   * exist (and that the caller may see); a missing id simply has no row.
   */
  public async updateChargesDescriptionAndType(params: {
    chargeIds: string[];
    userDescriptions: Array<string | null>;
    types: Array<charge_type | null>;
  }) {
    await this.auth.canWriteCharge();

    for (const chargeId of params.chargeIds) {
      this.invalidateCharge(chargeId);
    }
    const charges = await runQuery(this.db, rows.updateChargesDescriptionAndType(params));
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const [newCharge] = await runQuery(this.db, rows.updateAccountantApproval(params));
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public async generateCharge(params: IGenerateChargeParams, dbConnection?: IDatabaseConnection) {
    await this.auth.canWriteCharge();

    const fullParams = {
      isProperty: false,
      userDescription: null,
      optionalVAT: false,
      optionalDocuments: false,
      accountantStatus: 'UNAPPROVED' as accountant_status,
      ...params,
    };
    const [newCharge] = await runQuery(
      (dbConnection as Queryable | undefined) ?? this.db,
      rows.insertCharge(fullParams),
    );
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public async getChargesByFilters(
    params: IGetChargesByFiltersParams,
  ): Promise<IGetChargesByFiltersResult[]> {
    const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };
    // Normalized here rather than at the callers: this is the single chokepoint in
    // front of the SQL, and several resolvers build these params independently.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);
    // A value in both an include and its exclude list is dropped: the predicates are
    // ANDed in SQL, so exclude wins.

    const charges = await runQuery(
      this.db,
      chargesByFiltersQuery({
        ownerIds: withIds(params.ownerIds),
        IDs: nonEmpty(params.IDs),
        freeText,
        freeTextNumeric: toNumericSearchText(freeText),
        excludedFreeText,
        excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
        businessIds: withIds(params.businessIds),
        excludedBusinessIds: withIds(params.excludedBusinessIds),
        fromDate: params.fromDate ?? null,
        toDate: params.toDate ?? null,
        fromAnyDate: params.fromAnyDate ?? null,
        toAnyDate: params.toAnyDate ?? null,
        chargeType: params.chargeType ?? 'ALL',
        type: params.type ?? null,
        withoutInvoice: params.withoutInvoice ?? false,
        withoutReceipt: params.withoutReceipt ?? false,
        withoutDocuments: params.withoutDocuments ?? false,
        withoutTransactions: params.withoutTransactions ?? false,
        withOpenDocuments: params.withOpenDocuments ?? false,
        withoutLedger: params.withoutLedger ?? false,
        withoutTags: params.withoutTags ?? false,
        withMissingCounterparty: params.withMissingCounterparty ?? false,
        accountantStatuses: nonEmpty(params.accountantStatuses),
        tags: nonEmpty(params.tags),
        excludedTags: nonEmpty(params.excludedTags),
        businessTripIds: withIds(params.businessTripIds),
        accountIds: withIds(params.accountIds),
        excludedAccountIds: withIds(params.excludedAccountIds),
        missingInfo: nonEmpty(params.missingInfo),
        dividendPaymentBusinessIds: [...DIVIDEND_PAYMENT_BUSINESS_IDS],
        asc,
        sortColumn,
        // Unset means every matching charge; only the paged lists pass these.
        limit: params.limit ?? null,
        offset: params.offset ?? null,
      }),
    );
    // The enriched rows are supersets of the plain charge rows — prime the
    // by-id loader so field-resolver helpers don't re-fetch the same charges.
    charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
    return charges;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return runQuery(this.db, similarChargesQuery(params)) as Promise<
        IGetChargesByFiltersResult[]
      >;
    } catch (error) {
      const message = 'Failed to fetch similar charges';
      console.error(message, error);
      throw new Error(message, { cause: error });
    }
  }

  public async deleteChargesByIds(params: IDeleteChargesByIdsParams) {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    // No RETURNING: the statement yields no rows, as before.
    return runQuery(this.db, rows.deleteCharges(chargeIds)) as Promise<unknown[]> as Promise<
      IDeleteChargesByIdsResult[]
    >;
  }

  public async deleteCharge(chargeId: string) {
    return this.deleteChargesByIds({ chargeIds: [chargeId] });
  }

  public async invalidateCharge(chargeId: string) {
    this.getChargeByIdLoader.clear(chargeId);
  }

  public clearCache() {
    this.getChargeByIdLoader.clearAll();
  }
}
