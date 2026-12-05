import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import { runQuery } from '../../../shared/drizzle/run-query.js';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { Optional, TimelessDateString } from '../../../shared/types/index.js';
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
  IGetChargesByTransactionIdsResult,
  IGetSimilarChargesParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
} from '../types.js';
import {
  chargesByIds,
  chargesByTransactionIds,
  chargesMissingRequiredInfo,
  deleteCharges,
  insertCharge,
  updateAccountantApproval,
  updateCharge,
  updateCharges,
  updateChargesDescriptionAndType,
} from './charge-rows.query.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery, similarChargesQuery } from './charges-by-filters.query.js';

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

type IGetAdjustedChargesByFiltersParams = Optional<
  Omit<
    IGetChargesByFiltersParams,
    | 'tags'
    | 'businessIds'
    | 'businessTripIds'
    | 'accountIds'
    | 'excludedBusinessIds'
    | 'excludedTags'
    | 'excludedAccountIds'
  >,
  'ownerIds' | 'IDs' | 'asc' | 'sortColumn' | 'toDate' | 'fromDate'
> & {
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  toDate?: TimelessDateString | null;
  fromDate?: TimelessDateString | null;
  tags?: readonly string[] | null;
  businessIds?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
};

/** A list filter is set when it has an entry (with `truthy`, an entry that is not empty). */
function setList<T>(
  list: readonly T[] | null | undefined | void,
  { truthy = false } = {},
): readonly NonNullable<T>[] | null {
  const entries = truthy ? list?.filter(Boolean) : list;
  return entries?.length ? (list as readonly NonNullable<T>[]) : null;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private auth: ChargesAuthorizationProvider,
  ) {}

  private async batchChargesByIds(ids: readonly string[]) {
    const rows = await runQuery(this.db, chargesByIds(ids));
    return ids.map(id => rows.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    // The charge side is a LEFT JOIN, so Drizzle types its columns nullable; callers have always
    // read them as a charge row.
    const rows = (await runQuery(
      this.db,
      chargesByTransactionIds(transactionIds),
    )) as IGetChargesByTransactionIdsResult[];
    rows.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => rows.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    const rows = await runQuery(this.db, chargesMissingRequiredInfo());
    return rows.map(c => {
      this.getChargeByIdLoader.prime(c.id, c);
      return c;
    });
  }

  public async updateCharge(params: IUpdateChargeParams) {
    await this.auth.canWriteCharge();

    if (params.chargeId) {
      this.invalidateCharge(params.chargeId);
    }
    const [newCharge] = await runQuery(this.db, updateCharge(params));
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
    const { chargeIds, ...changes } = params;
    const rows = await runQuery(this.db, updateCharges(chargeIds, changes));
    rows.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
    return rows;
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
    const rows = await runQuery(this.db, updateChargesDescriptionAndType(params));
    for (const charge of rows) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return rows;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const [newCharge] = await runQuery(this.db, updateAccountantApproval(params));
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
    const [newCharge] = await runQuery(dbConnection ?? this.db, insertCharge(fullParams));
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    // The sort defaults apply only when the keys are absent: an explicit `asc: undefined` (or
    // null) sorts by id alone, as it always did.
    const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };
    // Normalized here rather than at the callers: this is the single chokepoint in front of the
    // SQL, and several resolvers build these params independently.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);

    // A value in both an include and its exclude list is dropped: the predicates are ANDed, so
    // exclude wins.
    const query = chargesByFiltersQuery(
      {
        IDs: setList(params.IDs) as readonly string[] | null,
        ownerIds: setList(params.ownerIds, { truthy: true }) as readonly string[] | null,
        freeText,
        freeTextNumeric: toNumericSearchText(freeText),
        excludedFreeText,
        excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
        businessIds: setList(params.businessIds, { truthy: true }),
        excludedBusinessIds: setList(params.excludedBusinessIds, { truthy: true }),
        fromDate: params.fromDate ?? null,
        fromAnyDate: params.fromAnyDate ?? null,
        toDate: params.toDate ?? null,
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
        accountantStatuses: setList(params.accountantStatuses),
        tags: setList(params.tags),
        excludedTags: setList(params.excludedTags),
        businessTripIds: setList(params.businessTripIds, { truthy: true }),
        accountIds: setList(params.accountIds, { truthy: true }),
        excludedAccountIds: setList(params.excludedAccountIds, { truthy: true }),
        missingInfo: setList(params.missingInfo),
        asc: asc ?? null,
        sortColumn: sortColumn ?? null,
        // Unset means every matching charge; only the paged lists pass these.
        limit: params.limit ?? null,
        offset: params.offset ?? null,
      },
      DIVIDEND_PAYMENT_BUSINESS_IDS,
    );
    return runQuery(this.db, query).then(rows => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      rows.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return rows;
    }) as Promise<IGetChargesByFiltersResult[]>;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return runQuery(this.db, similarChargesQuery(params)) as unknown as Promise<
        IGetChargesByFiltersResult[]
      >;
    } catch (error) {
      const message = 'Failed to fetch similar charges';
      console.error(message, error);
      throw new Error(message, { cause: error });
    }
  }

  public async deleteChargesByIds(
    params: IDeleteChargesByIdsParams,
  ): Promise<IDeleteChargesByIdsResult[]> {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    await runQuery(this.db, deleteCharges(chargeIds));
    return [];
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
