import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import { compile, runQuery, type CompiledQuery } from '../../../shared/helpers/sequelize-sql.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { IGetChargesByFiltersResult } from '../types.js';
import {
  deleteCharges,
  insertCharge,
  selectChargesByIds,
  selectChargesByTransactionIds,
  selectChargesMissingRequiredInfo,
  updateAccountantStatus,
  updateCharges,
  updateDescriptionsAndTypes,
} from './charge-statements.sql.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery } from './charges-by-filters.sql.js';
import {
  type accountant_status,
  type charge_type,
  type ChargeRow,
  type IBatchUpdateChargesParams,
  type IDeleteChargesByIdsParams,
  type IGenerateChargeParams,
  type IGetSimilarChargesParams,
  type IUpdateAccountantApprovalParams,
  type IUpdateChargeParams,
} from './charges.models.js';
import { similarChargesQuery } from './similar-charges.sql.js';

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

type IdList = readonly (string | null | void)[];

type IGetAdjustedChargesByFiltersParams = {
  ownerIds?: IdList | null;
  IDs?: IdList | null;
  asc?: boolean | null | void;
  sortColumn?: string | null | void;
  /** Ignored: kept for compatibility; the accountant-status filter applies when the list is set. */
  isAccountantStatuses?: number | null | void;
  accountantStatuses?: accountant_status[] | null | void;
  chargeType?: string | null | void;
  type?: charge_type | null | void;
  freeText?: string | null | void;
  excludedFreeText?: string | null | void;
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  fromAnyDate?: string | null | void;
  toAnyDate?: string | null | void;
  withMissingCounterparty?: boolean | null | void;
  withOpenDocuments?: boolean | null | void;
  withoutDocuments?: boolean | null | void;
  withoutInvoice?: boolean | null | void;
  withoutLedger?: boolean | null | void;
  withoutReceipt?: boolean | null | void;
  withoutTags?: boolean | null | void;
  withoutTransactions?: boolean | null | void;
  limit?: number | string | null | void;
  offset?: number | string | null | void;
  /** Charges missing any of these, as validateCharge reports them. */
  missingInfo?: readonly MissingChargeInfo[] | null;
  tags?: readonly string[] | null;
  businessIds?: readonly string[] | null;
  businessTripIds?: readonly string[] | null;
  accountIds?: readonly string[] | null;
  excludedBusinessIds?: readonly string[] | null;
  excludedTags?: readonly string[] | null;
  excludedAccountIds?: readonly string[] | null;
};

/** The list when it has an entry (a non-blank one, given `ignoreBlank`), else `undefined`. */
function whenSet<T>(
  list: readonly T[] | null | void,
  ignoreBlank = false,
): readonly T[] | undefined {
  return list?.some(entry => !ignoreBlank || !!entry) ? list : undefined;
}

/** An id list to match `IN (…)`: a missing entry is a NULL, which matches nothing. */
const idList = (ids: IdList | undefined) => ids?.map(id => id ?? null);

const orUndefined = <T>(value: T | null | void): T | undefined => value ?? undefined;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private auth: ChargesAuthorizationProvider,
  ) {}

  private run<Row = ChargeRow>(query: CompiledQuery, db: IDatabaseConnection = this.db) {
    return runQuery<Row>(db, query);
  }

  private async batchChargesByIds(ids: readonly string[]) {
    const charges = await this.run(selectChargesByIds(ids));
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const charges = await this.run<ChargeRow & { transaction_id: string }>(
      selectChargesByTransactionIds(transactionIds),
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    const charges = await this.run(selectChargesMissingRequiredInfo());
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
    const [newCharge] = await this.run(updateCharges(params, params.chargeId));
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
    const charges = await this.run(updateCharges(params, params.chargeIds));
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
    const charges = await this.run(updateDescriptionsAndTypes(params));
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const [newCharge] = await this.run(updateAccountantStatus(params));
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
    const [newCharge] = await this.run(insertCharge(fullParams), dbConnection);
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    // A value in both an include and its exclude list is dropped: the predicates are
    // ANDed in SQL, so exclude wins. Normalized here rather than at the callers: this is the
    // single chokepoint in front of the SQL, and several resolvers build these params
    // independently.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);
    // A key the caller passes as undefined overrides the default, as it always has.
    const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };

    const query = chargesByFiltersQuery({
      ownerIds: idList(whenSet(params.ownerIds, true)),
      IDs: idList(whenSet(params.IDs)),
      freeText: orUndefined(freeText),
      freeTextNumeric: orUndefined(toNumericSearchText(freeText)),
      excludedFreeText: orUndefined(excludedFreeText),
      excludedFreeTextNumeric: orUndefined(toNumericSearchText(excludedFreeText)),
      businessIds: whenSet(params.businessIds, true),
      excludedBusinessIds: whenSet(params.excludedBusinessIds, true),
      fromDate: orUndefined(params.fromDate),
      toDate: orUndefined(params.toDate),
      fromAnyDate: orUndefined(params.fromAnyDate),
      toAnyDate: orUndefined(params.toAnyDate),
      chargeType: params.chargeType ?? 'ALL',
      type: orUndefined(params.type),
      withoutInvoice: params.withoutInvoice ?? false,
      withoutReceipt: params.withoutReceipt ?? false,
      withoutDocuments: params.withoutDocuments ?? false,
      withoutTransactions: params.withoutTransactions ?? false,
      withOpenDocuments: params.withOpenDocuments ?? false,
      withoutLedger: params.withoutLedger ?? false,
      accountantStatuses: whenSet(params.accountantStatuses),
      tags: whenSet(params.tags),
      excludedTags: whenSet(params.excludedTags),
      withoutTags: params.withoutTags ?? false,
      businessTripIds: whenSet(params.businessTripIds, true),
      accountIds: whenSet(params.accountIds, true),
      excludedAccountIds: whenSet(params.excludedAccountIds, true),
      withMissingCounterparty: params.withMissingCounterparty ?? false,
      missingInfo: whenSet(params.missingInfo),
      dividendPaymentBusinessIds: DIVIDEND_PAYMENT_BUSINESS_IDS,
      sort: { column: sortColumn, ascending: asc },
      limit: orUndefined(params.limit),
      offset: orUndefined(params.offset),
    });
    return this.run<IGetChargesByFiltersResult>(compile(query)).then(charges => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    });
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return this.run(compile(similarChargesQuery(params))) as Promise<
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

    return this.run<void>(deleteCharges(chargeIds));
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
