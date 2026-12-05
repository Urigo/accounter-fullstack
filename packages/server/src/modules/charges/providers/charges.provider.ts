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
  IDeleteChargesByIdsResult,
  IGenerateChargeParams,
  IGetChargesByFiltersParams,
  IGetChargesByFiltersResult,
  IGetChargesByMissingRequiredInfoResult,
  IGetChargesByTransactionIdsResult,
  IGetSimilarChargesParams,
  IGetSimilarChargesResult,
  IUpdateAccountantApprovalParams,
  IUpdateChargeParams,
  IUpdateChargesDescriptionAndTypeResult,
} from '../types.js';
import {
  businessesByCharge,
  documentsByCharge,
  ledgerByCharge,
  tagsByCharge,
  transactionsByCharge,
} from './charge-aggregates.query.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery } from './charges-by-filters.query.js';
import { listOrNull, orNull, qb, rows, rowsAs } from './charges.knex.js';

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

const CHARGES = 'accounter_schema.charges';

/** `column = COALESCE(value, column)` for each field of a charge update: unset keeps the value. */
function chargeFieldUpdates(fields: Omit<IUpdateChargeParams, 'chargeId'>) {
  const keepUnlessSet = (column: string, value: string | boolean | null | void) =>
    qb.raw('COALESCE(?, ??)', [value ?? null, column]);
  return {
    user_description: keepUnlessSet('user_description', fields.userDescription),
    type: keepUnlessSet('type', fields.type),
    invoice_payment_currency_diff: keepUnlessSet(
      'invoice_payment_currency_diff',
      fields.isInvoicePaymentDifferentCurrency,
    ),
    accountant_status: keepUnlessSet('accountant_status', fields.accountantStatus),
    tax_category_id: keepUnlessSet('tax_category_id', fields.taxCategoryId),
    optional_vat: keepUnlessSet('optional_vat', fields.optionalVAT),
    documents_optional_flag: keepUnlessSet('documents_optional_flag', fields.optionalDocuments),
    is_property: keepUnlessSet('is_property', fields.isProperty),
  };
}

/** The earliest date a charge has, for the newest-first order of similar charges. */
const SIMILAR_CHARGES_ORDER = `(
  COALESCE(
    COALESCE(dbc.min_event_date, dbc.min_any_event_date),
    tbc.min_debit_date,
    tbc.min_event_date,
    lbc.min_value_date,
    lbc.min_invoice_date
  ),
  COALESCE(tbc.min_event_date, COALESCE(dbc.min_event_date, dbc.min_any_event_date)),
  c.id
) DESC`;

/**
 * The owner's charges that share the counterparty (or the whole set of counterparties) of a
 * charge, narrowed to those missing what the caller is about to fill in.
 */
function similarChargesQuery(params: IGetSimilarChargesParams) {
  const { tagsDifferentThan, descriptionDifferentThan } = params;
  return qb
    .queryBuilder()
    .with(
      'owner_charges',
      qb.select('c.*').from(`${CHARGES} as c`).where('c.owner_id', orNull(params.ownerId)),
    )
    .with('transactions_by_charge', transactionsByCharge('owner_charges'))
    .with('documents_by_charge', documentsByCharge('owner_charges'))
    .with('businesses_by_charge', businessesByCharge('owner_charges', { withMiscExpenses: false }))
    .with('tags_by_charge', tagsByCharge('owner_charges'))
    .with('ledger_by_charge', ledgerByCharge('owner_charges'))
    .select('c.*')
    .from('owner_charges as c')
    .leftJoin('transactions_by_charge as tbc', 'tbc.charge_id', 'c.id')
    .leftJoin('documents_by_charge as dbc', 'dbc.charge_id', 'c.id')
    .leftJoin('businesses_by_charge as bbc', 'bbc.charge_id', 'c.id')
    .leftJoin('accounter_schema.businesses as b', join =>
      join
        .on('b.id', qb.raw('bbc.filtered_business_array[1]'))
        .andOn(qb.raw('array_length(bbc.filtered_business_array, 1) = 1')),
    )
    .leftJoin('tags_by_charge as tgc', 'tgc.charge_id', 'c.id')
    .leftJoin('ledger_by_charge as lbc', 'lbc.charge_id', 'c.id')
    .modify(q => {
      if (params.withMissingTags === true) q.whereNull('tgc.tags_array');
      if (params.withMissingDescription === true) q.whereNull('c.user_description');
      if (tagsDifferentThan != null) {
        q.whereRaw('NOT ((tgc.tags_array @> ?::uuid[]) AND (tgc.tags_array <@ ?::uuid[]))', [
          tagsDifferentThan,
          tagsDifferentThan,
        ]);
      }
      if (descriptionDifferentThan != null) {
        q.whereRaw('c.user_description IS DISTINCT FROM ?', [descriptionDifferentThan]);
      }
    })
    .whereRaw(
      `((b.id IS NOT NULL AND b.id = ?::uuid)
        OR (
          bbc.business_array IS NOT NULL
          AND bbc.business_array @> ?::uuid[]
          AND bbc.business_array <@ ?::uuid[]
        ))`,
      [orNull(params.businessId), orNull(params.businessArray), orNull(params.businessArray)],
    )
    .orderByRaw(SIMILAR_CHARGES_ORDER);
}

type IGetAdjustedChargesByFiltersParams = Optional<
  Omit<
    IGetChargesByFiltersParams,
    | 'isOwnerIds'
    | 'isBusinessIds'
    | 'businessIds'
    | 'isIDs'
    | 'isTags'
    | 'tags'
    | 'isBusinessTripIds'
    | 'businessTripIds'
    | 'isAccountIds'
    | 'accountIds'
    | 'freeTextNumeric'
    | 'isExcludedBusinessIds'
    | 'excludedBusinessIds'
    | 'isExcludedTags'
    | 'excludedTags'
    | 'isExcludedAccountIds'
    | 'excludedAccountIds'
    | 'excludedFreeTextNumeric'
    | 'isMissingInfo'
    | 'missingInfo'
    | 'dividendPaymentBusinessIds'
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
    const charges = await rows(this.db, qb(CHARGES).select('*').whereIn('id', ids));
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    const charges = await rowsAs<IGetChargesByTransactionIdsResult>(
      this.db,
      qb
        .select({ transaction_id: 't.id' }, 'c.*')
        .from('accounter_schema.transactions as t')
        .leftJoin(`${CHARGES} as c`, 't.charge_id', 'c.id')
        .whereIn('t.id', transactionIds),
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    const charges = await rowsAs<IGetChargesByMissingRequiredInfoResult>(
      this.db,
      qb
        .select('c.*')
        .from(`${CHARGES} as c`)
        .leftJoin('accounter_schema.charge_tags as t', 't.charge_id', 'c.id')
        .whereNull('c.user_description')
        .orWhereNull('t.tag_id'),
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
    const [newCharge] = await rows(
      this.db,
      qb(CHARGES)
        .update(chargeFieldUpdates(params))
        .where('id', orNull(params.chargeId))
        .returning('*'),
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
    const charges = await rows(
      this.db,
      qb(CHARGES)
        .update(chargeFieldUpdates(params))
        .whereIn('id', listOrNull(params.chargeIds))
        .returning('*'),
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
    // Knex does not type `RETURNING charges.*` (`*` would add the columns of `u`), so it is named.
    const charges = await rowsAs<IUpdateChargesDescriptionAndTypeResult>(
      this.db,
      qb(CHARGES)
        .update({
          user_description: qb.raw('COALESCE(u.user_description, charges.user_description)'),
          type: qb.raw('COALESCE(u.type, charges.type)'),
        })
        // The three arrays are read position by position; a NULL entry keeps the stored value.
        .updateFrom(
          qb.raw(
            `unnest(?::uuid[], ?::text[], ?::accounter_schema.charge_type[])
              AS u(id, user_description, type)`,
            // Knex types array bindings without NULL entries; pg sends a null entry as NULL.
            [params.chargeIds, params.userDescriptions as string[], params.types as string[]],
          ),
        )
        .where('charges.id', qb.ref('u.id'))
        .returning('charges.*'),
    );
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    const [newCharge] = await rows(
      this.db,
      qb(CHARGES)
        .update({ accountant_status: orNull(params.accountantStatus) })
        .where('id', orNull(params.chargeId))
        .returning('*'),
    );
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public async generateCharge(params: IGenerateChargeParams, dbConnection?: IDatabaseConnection) {
    await this.auth.canWriteCharge();

    // An explicit `undefined` in `params` overrides the default, and is stored as NULL.
    const charge = {
      isProperty: false,
      userDescription: null,
      optionalVAT: false,
      optionalDocuments: false,
      accountantStatus: 'UNAPPROVED' as accountant_status,
      ...params,
    };
    const [newCharge] = await rows(
      dbConnection ?? this.db,
      qb(CHARGES)
        .insert({
          owner_id: orNull(charge.ownerId),
          type: orNull(charge.type),
          accountant_status: orNull(charge.accountantStatus),
          user_description: orNull(charge.userDescription),
          tax_category_id: orNull(charge.taxCategoryId),
          optional_vat: orNull(charge.optionalVAT),
          documents_optional_flag: orNull(charge.optionalDocuments),
          is_property: orNull(charge.isProperty),
        })
        .returning('*'),
    );
    if (newCharge) {
      this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    }
    return newCharge;
  }

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    /** A list filter applies when it has a value; some lists ignore empty entries for that. */
    const listFilter = <T>(list: readonly T[] | null | void, skipEmptyEntries = true) =>
      (skipEmptyEntries ? list?.filter(Boolean) : list)?.length ? list! : null;
    // Normalized here rather than at the callers: this is the single chokepoint in front of the
    // SQL, and several resolvers build these params independently.
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);
    // Spread over the defaults, so an explicit `undefined` unsets the sort, as it always has.
    const { asc, sortColumn } = { asc: false, sortColumn: 'event_date', ...params };

    // A value in both an include and its exclude list is dropped: the predicates are ANDed in
    // SQL, so exclude wins. Unset limit and offset mean every matching charge.
    const query = chargesByFiltersQuery({
      ...params,
      ownerIds: listFilter(params.ownerIds),
      IDs: listFilter(params.IDs, false),
      businessIds: listFilter(params.businessIds),
      excludedBusinessIds: listFilter(params.excludedBusinessIds),
      tags: listFilter(params.tags, false),
      excludedTags: listFilter(params.excludedTags, false),
      accountIds: listFilter(params.accountIds),
      excludedAccountIds: listFilter(params.excludedAccountIds),
      businessTripIds: listFilter(params.businessTripIds),
      accountantStatuses: listFilter(params.accountantStatuses, false),
      missingInfo: listFilter(params.missingInfo, false),
      freeText,
      freeTextNumeric: toNumericSearchText(freeText),
      excludedFreeText,
      excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
      chargeType: params.chargeType ?? 'ALL',
      asc,
      sortColumn,
      dividendPaymentBusinessIds: DIVIDEND_PAYMENT_BUSINESS_IDS,
    });
    return rowsAs<IGetChargesByFiltersResult>(this.db, query).then(charges => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    });
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return rowsAs<IGetSimilarChargesResult>(this.db, similarChargesQuery(params)) as Promise<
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

    return rowsAs<IDeleteChargesByIdsResult>(this.db, qb(CHARGES).whereIn('id', chargeIds).del());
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
