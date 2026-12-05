import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import { execute, kysely } from '../../../shared/kysely/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  accountant_statusArray,
  charge_type,
  IBatchUpdateChargesParams,
  IDeleteChargesByIdsParams,
  IDeleteChargesByIdsResult,
  IGenerateChargeParams,
  IGetChargesByFiltersResult,
  IGetChargesByTransactionIdsResult,
  IGetSimilarChargesParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
  NumberOrString,
} from '../types.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery, type ChargeListFilters } from './charges-by-filters.query.js';
import {
  chargesByMissingRequiredInfoQuery,
  chargesDescriptionAndTypeUpdate,
  chargeUpdate,
  similarChargesQuery,
} from './charges.query.js';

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

type IGetAdjustedChargesByFiltersParams = {
  ownerIds?: readonly (string | null | void)[] | null;
  IDs?: readonly (string | null | void)[] | null;
  freeText?: string | null | void;
  excludedFreeText?: string | null | void;
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  fromAnyDate?: string | null | void;
  toAnyDate?: string | null | void;
  businessIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  tags?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountantStatuses?: accountant_statusArray | null | void;
  /** 'ALL' (the default), 'INCOME' or 'EXPENSE' */
  chargeType?: string | null | void;
  type?: charge_type | null | void;
  withoutInvoice?: boolean | null | void;
  withoutReceipt?: boolean | null | void;
  withoutDocuments?: boolean | null | void;
  withoutTransactions?: boolean | null | void;
  withOpenDocuments?: boolean | null | void;
  withoutLedger?: boolean | null | void;
  withoutTags?: boolean | null | void;
  withMissingCounterparty?: boolean | null | void;
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  asc?: boolean | null | void;
  sortColumn?: string | null | void;
  /**
   * Page the sorted result; unset means every matching charge, so callers that need the whole
   * set pass neither. `total_count` is the number of matching charges before the page.
   */
  limit?: NumberOrString | null | void;
  offset?: NumberOrString | null | void;
};

/** A list filter is on when the list has an entry (for some lists, a non-empty one). */
function listOrNull<T>(list: readonly T[] | null | undefined | void, onlyTruthy = false) {
  if (!list) return null;
  return (onlyTruthy ? list.filter(Boolean) : list).length ? list : null;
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
    const charges = await execute(
      this.db,
      kysely.selectFrom('accounter_schema.charges').selectAll().where('id', 'in', ids),
    );
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const charges = await execute(
      this.db,
      kysely
        .selectFrom('accounter_schema.transactions as t')
        .leftJoin('accounter_schema.charges as c', 't.charge_id', 'c.id')
        .select('t.id as transaction_id')
        .selectAll('c')
        .where('t.id', 'in', transactionIds)
        // A transaction always has a charge (the column is NOT NULL), so the LEFT JOIN finds one.
        .$castTo<IGetChargesByTransactionIdsResult>(),
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    return execute(this.db, chargesByMissingRequiredInfoQuery()).then(charges =>
      charges.map(c => {
        this.getChargeByIdLoader.prime(c.id, c);
        return c;
      }),
    );
  }

  public async updateCharge(params: IUpdateChargeParams) {
    await this.auth.canWriteCharge();

    if (params.chargeId) {
      this.invalidateCharge(params.chargeId);
    }
    const query = chargeUpdate(params)
      .where('id', '=', params.chargeId ?? null)
      .returningAll();
    return execute(this.db, query).then(([newCharge]) => {
      if (newCharge) {
        this.invalidateCharge(newCharge.id);
        this.getChargeByIdLoader.prime(newCharge.id, newCharge);
      }
      return newCharge;
    });
  }

  public async batchUpdateCharges(params: IBatchUpdateChargesParams) {
    await this.auth.canWriteCharge();

    params.chargeIds.map(chargeId => {
      if (chargeId) {
        this.invalidateCharge(chargeId);
      }
    });
    // A null id is sent as NULL, as before; it matches nothing.
    const query = chargeUpdate(params)
      .where('id', 'in', params.chargeIds as string[])
      .returningAll();
    const charges = await execute(this.db, query);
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
    const charges = await execute(this.db, chargesDescriptionAndTypeUpdate(params));
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const query = kysely
      .updateTable('accounter_schema.charges')
      .set({ accountant_status: params.accountantStatus ?? null! })
      .where('id', '=', params.chargeId ?? null)
      .returningAll();
    const [newCharge] = await execute(this.db, query);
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
    // Every column is listed, so an undefined value inserts NULL as before (Kysely would drop the
    // column and let its default apply).
    const query = kysely
      .insertInto('accounter_schema.charges')
      .values({
        owner_id: fullParams.ownerId ?? null!,
        type: fullParams.type ?? null,
        accountant_status: fullParams.accountantStatus ?? null!,
        user_description: fullParams.userDescription ?? null,
        tax_category_id: fullParams.taxCategoryId ?? null,
        optional_vat: fullParams.optionalVAT ?? null!,
        documents_optional_flag: fullParams.optionalDocuments ?? null!,
        is_property: fullParams.isProperty ?? null!,
      })
      .returningAll();
    const [newCharge] = await execute(dbConnection ?? this.db, query);
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    // A value in both an include and its exclude list is dropped: the predicates are ANDed in
    // SQL, so exclude wins.
    // Normalized here rather than at the callers: this is the single chokepoint in front of the
    // SQL, and several resolvers build these params independently.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);
    const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };

    const filters: ChargeListFilters = {
      ids: listOrNull(params.IDs),
      ownerIds: listOrNull(params.ownerIds, true),
      freeText,
      freeTextNumeric: toNumericSearchText(freeText),
      excludedFreeText,
      excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
      businessIds: listOrNull(params.businessIds, true),
      excludedBusinessIds: listOrNull(params.excludedBusinessIds, true),
      tags: listOrNull(params.tags),
      excludedTags: listOrNull(params.excludedTags),
      accountIds: listOrNull(params.accountIds, true),
      excludedAccountIds: listOrNull(params.excludedAccountIds, true),
      businessTripIds: listOrNull(params.businessTripIds, true),
      accountantStatuses: listOrNull(params.accountantStatuses),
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
      missingInfo: listOrNull(params.missingInfo),
      dividendPaymentBusinessIds: DIVIDEND_PAYMENT_BUSINESS_IDS,
      asc,
      sortColumn,
      limit: params.limit ?? null,
      offset: params.offset ?? null,
    };
    return execute(this.db, chargesByFiltersQuery(filters)).then(charges => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    }) as Promise<IGetChargesByFiltersResult[]>;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return execute(this.db, similarChargesQuery(params)) as Promise<IGetChargesByFiltersResult[]>;
    } catch (error) {
      const message = 'Failed to fetch similar charges';
      console.error(message, error);
      throw new Error(message, { cause: error });
    }
  }

  public async deleteChargesByIds(params: IDeleteChargesByIdsParams) {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    // A DELETE without RETURNING has no rows: this resolves to [] as before.
    return execute(
      this.db,
      kysely.deleteFrom('accounter_schema.charges').where('id', 'in', chargeIds),
    ) as unknown as Promise<IDeleteChargesByIdsResult[]>;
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
