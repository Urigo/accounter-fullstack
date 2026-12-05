import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { Optional, TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
  IBatchUpdateChargesParams,
  IDeleteChargesByIdsParams,
  IGenerateChargeParams,
  IGetChargesByFiltersParams,
  IGetChargesByFiltersResult,
  IGetChargesByTransactionIdsResult,
  IGetSimilarChargesParams,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
} from '../types.js';
import { ChargeEntity, type ChargeRow } from './charge.entity.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import {
  chargesListSql,
  similarChargesSql,
  type ChargesListFilters,
  type ChargesListSort,
} from './charges.queries.js';
import { TABLE } from './tables.js';
import { run, sqlBuilder, type NewQuery } from './typeorm.js';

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
    | 'businessIds'
    | 'tags'
    | 'businessTripIds'
    | 'accountIds'
    | 'excludedBusinessIds'
    | 'excludedTags'
    | 'excludedAccountIds'
    | 'missingInfo'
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

/** The list, or `null` when it has no entries (after dropping empty ones, when `compact`). */
function listFilter<T>(
  list: readonly T[] | null | undefined | void,
  { compact }: { compact: boolean },
): readonly T[] | null {
  if (!list) {
    return null;
  }
  const entries = compact ? list.filter(Boolean) : list;
  return entries.length ? list : null;
}

const SORT_COLUMNS: readonly string[] = ['event_date', 'event_amount', 'abs_event_amount'];

/**
 * The filters as the list query reads them: an empty list or an unset value filters nothing.
 *
 * A value in both an include and its exclude list is dropped: the predicates are ANDed, so
 * exclude wins.
 */
function toListFilters(params: IGetAdjustedChargesByFiltersParams): ChargesListFilters {
  // Spread, not `??`: a caller passing `asc: undefined` explicitly gets no sort, as it always did.
  const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };
  const sort: ChargesListSort | null =
    typeof asc === 'boolean' && sortColumn && SORT_COLUMNS.includes(sortColumn)
      ? { column: sortColumn as ChargesListSort['column'], asc }
      : null;

  // Normalized here rather than at the callers: this is the single chokepoint in front of the
  // SQL, and several resolvers build these params independently.
  const freeText = normalizeSearchText(params.freeText);
  const excludedFreeText = normalizeSearchText(params.excludedFreeText);

  return {
    IDs: listFilter(params.IDs, { compact: false }),
    ownerIds: listFilter(params.ownerIds, { compact: true }),
    freeText,
    freeTextNumeric: toNumericSearchText(freeText),
    excludedFreeText,
    excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
    businessIds: listFilter(params.businessIds, { compact: true }),
    excludedBusinessIds: listFilter(params.excludedBusinessIds, { compact: true }),
    tags: listFilter(params.tags, { compact: false }),
    excludedTags: listFilter(params.excludedTags, { compact: false }),
    accountIds: listFilter(params.accountIds, { compact: true }),
    excludedAccountIds: listFilter(params.excludedAccountIds, { compact: true }),
    businessTripIds: listFilter(params.businessTripIds, { compact: true }),
    accountantStatuses: listFilter(params.accountantStatuses, { compact: false }),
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
    missingInfo: listFilter(params.missingInfo, { compact: false }),
    dividendPaymentBusinessIds: DIVIDEND_PAYMENT_BUSINESS_IDS,
    sort,
    // Unset means every matching charge; only the paged lists pass these.
    limit: params.limit ?? null,
    offset: params.offset ?? null,
  };
}

/**
 * The charge fields an update sets. `COALESCE(:param, column)`: a null or absent value keeps the
 * stored one.
 */
function coalescedChargeUpdate(
  q: NewQuery,
  params: IUpdateChargeParams | IBatchUpdateChargesParams,
) {
  const keep = (param: string, column: string) => () => `COALESCE(:${param}, ${column})`;
  return q()
    .update(ChargeEntity)
    .set({
      user_description: keep('userDescription', 'user_description'),
      type: keep('type', 'type'),
      invoice_payment_currency_diff: keep(
        'isInvoicePaymentDifferentCurrency',
        'invoice_payment_currency_diff',
      ),
      accountant_status: keep('accountantStatus', 'accountant_status'),
      tax_category_id: keep('taxCategoryId', 'tax_category_id'),
      optional_vat: keep('optionalVAT', 'optional_vat'),
      documents_optional_flag: keep('optionalDocuments', 'documents_optional_flag'),
      is_property: keep('isProperty', 'is_property'),
    })
    .setParameters({
      userDescription: params.userDescription ?? null,
      type: params.type ?? null,
      isInvoicePaymentDifferentCurrency: params.isInvoicePaymentDifferentCurrency ?? null,
      accountantStatus: params.accountantStatus ?? null,
      taxCategoryId: params.taxCategoryId ?? null,
      optionalVAT: params.optionalVAT ?? null,
      optionalDocuments: params.optionalDocuments ?? null,
      isProperty: params.isProperty ?? null,
    })
    .returning('*');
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
    const q = await sqlBuilder();
    const charges = await run<ChargeRow>(
      this.db,
      q().select('c.*').from(ChargeEntity, 'c').where('c.id IN (:...ids)', { ids }),
    );
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const q = await sqlBuilder();
    const charges = await run<IGetChargesByTransactionIdsResult>(
      this.db,
      q()
        .select('t.id', 'transaction_id')
        .addSelect('c.*')
        .from(TABLE.transactions, 't')
        .leftJoin(ChargeEntity, 'c', 't.charge_id = c.id')
        .where('t.id IN (:...transactionIds)', { transactionIds }),
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    const q = await sqlBuilder();
    const charges = await run<ChargeRow>(
      this.db,
      q()
        .select('c.*')
        .from(ChargeEntity, 'c')
        .leftJoin(TABLE.chargeTags, 't', 't.charge_id = c.id')
        .where('c.user_description IS NULL OR t.tag_id IS NULL'),
    );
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
    const q = await sqlBuilder();
    const [newCharge] = await run<ChargeRow>(
      this.db,
      coalescedChargeUpdate(q, params).where('id = :chargeId', {
        chargeId: params.chargeId ?? null,
      }),
    );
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
    const q = await sqlBuilder();
    const charges = await run<ChargeRow>(
      this.db,
      coalescedChargeUpdate(q, params).where('id IN (:...chargeIds)', {
        chargeIds: params.chargeIds,
      }),
    );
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
    // Raw SQL: TypeORM's UPDATE builder has no FROM clause, and the arrays are read position by
    // position through `unnest`. `pg` sends a JS null element as SQL NULL, which is exactly the
    // "keep this field" the COALESCE reads.
    const { rows: charges } = await this.db.query<ChargeRow>(
      `UPDATE accounter_schema.charges c
       SET
         user_description = COALESCE(u.user_description, c.user_description),
         type = COALESCE(u.type, c.type)
       FROM unnest($1::uuid[], $2::text[], $3::accounter_schema.charge_type[])
         AS u(id, user_description, type)
       WHERE c.id = u.id
       RETURNING c.*`,
      [params.chargeIds, params.userDescriptions, params.types],
    );
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const q = await sqlBuilder();
    const [newCharge] = await run<ChargeRow>(
      this.db,
      q()
        .update(ChargeEntity)
        .set({ accountant_status: () => ':accountantStatus' })
        .where('id = :chargeId')
        .setParameters({
          accountantStatus: params.accountantStatus ?? null,
          chargeId: params.chargeId ?? null,
        })
        .returning('*'),
    );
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
    const q = await sqlBuilder();
    // Every column gets a value: an unset one is NULL, never the column's DEFAULT.
    const [newCharge] = await run<ChargeRow>(
      dbConnection ?? this.db,
      q()
        .insert()
        .into(ChargeEntity, [
          'owner_id',
          'type',
          'accountant_status',
          'user_description',
          'tax_category_id',
          'optional_vat',
          'documents_optional_flag',
          'is_property',
        ])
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
        .returning('*'),
    );
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public async getChargesByFilters(
    params: IGetAdjustedChargesByFiltersParams,
  ): Promise<IGetChargesByFiltersResult[]> {
    const q = await sqlBuilder();
    const [text, values] = chargesListSql(q, toListFilters(params));
    const { rows: charges } = await this.db.query<IGetChargesByFiltersResult>(text, values);
    // The enriched rows are supersets of the plain charge rows — prime the by-id loader so
    // field-resolver helpers don't re-fetch the same charges.
    charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
    return charges;
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      const q = await sqlBuilder();
      const [text, values] = similarChargesSql(q, {
        ownerId: params.ownerId ?? null,
        businessId: params.businessId ?? null,
        businessArray: params.businessArray ?? null,
        withMissingTags: params.withMissingTags === true,
        withMissingDescription: params.withMissingDescription === true,
        tagsDifferentThan: params.tagsDifferentThan ?? null,
        descriptionDifferentThan: params.descriptionDifferentThan ?? null,
      });
      // Returned, not awaited: as before, a failing query rejects with its own error.
      return this.db.query<IGetChargesByFiltersResult>(text, values).then(({ rows }) => rows);
    } catch (error) {
      const message = 'Failed to fetch similar charges';
      console.error(message, error);
      throw new Error(message, { cause: error });
    }
  }

  public async deleteChargesByIds(params: IDeleteChargesByIdsParams) {
    const chargeIds = params.chargeIds.filter((chargeId): chargeId is string => !!chargeId);

    await this.auth.canDeleteChargesByIds(chargeIds);

    const q = await sqlBuilder();
    return run<void>(
      this.db,
      q().delete().from(ChargeEntity).where('id IN (:...chargeIds)', { chargeIds }),
    );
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
