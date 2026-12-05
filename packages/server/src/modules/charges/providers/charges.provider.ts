import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import type { IDatabaseConnection } from '@pgtyped/runtime';
import { Prisma } from '../../../__generated__/prisma/client.js';
import type { MissingChargeInfo } from '../../../shared/enums.js';
import type { Optional, TimelessDateString } from '../../../shared/types/index.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../../admin-context/helpers/dividend-payment-businesses.js';
import {
  prismaOn,
  type PrismaQueryTarget,
  type TenantPrismaClient,
} from '../../app-providers/prisma-tenant-adapter.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  accountant_status,
  charge_type,
  ChargeRow,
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
  IUpdateChargesDescriptionAndTypeParams,
} from '../types.js';
import { ChargesAuthorizationProvider } from './charges-authorization.provider.js';
import { chargesByFiltersQuery } from './charges-by-filters.query.js';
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

/**
 * The fields an update sets, as Prisma `data`. A null or missing parameter keeps the stored value
 * (the old statement's `COALESCE($param, column)`), so it becomes `undefined`, which Prisma leaves
 * out. `updated_at` is always named: the table's BEFORE UPDATE trigger stamps it with `now()`
 * whatever is sent, and naming it makes Prisma send the UPDATE (and fire the trigger) even when no
 * field changes, as the old statement always did.
 */
function chargeUpdates(params: Omit<IUpdateChargeParams, 'chargeId'>) {
  return {
    user_description: params.userDescription ?? undefined,
    type: params.type ?? undefined,
    invoice_payment_currency_diff: params.isInvoicePaymentDifferentCurrency ?? undefined,
    accountant_status: params.accountantStatus ?? undefined,
    tax_category_id: params.taxCategoryId ?? undefined,
    optional_vat: params.optionalVAT ?? undefined,
    documents_optional_flag: params.optionalDocuments ?? undefined,
    is_property: params.isProperty ?? undefined,
    updated_at: new Date(),
  } satisfies Prisma.chargesUpdateManyMutationInput;
}

/** Runs a statement Prisma does not build, returning the rows as `pg` parses them. */
async function rows<Row>(target: PrismaQueryTarget, query: Prisma.Sql): Promise<Row[]> {
  const result = await target.query(query.text, query.values);
  return result.rows as Row[];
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
  private prismaClient: TenantPrismaClient | null = null;

  constructor(
    private db: TenantAwareDBClient,
    private auth: ChargesAuthorizationProvider,
  ) {}

  /** The Prisma client of this operation: every query it sends goes through `this.db`. */
  private get prisma(): TenantPrismaClient {
    this.prismaClient ??= prismaOn(this.db);
    return this.prismaClient;
  }

  private async batchChargesByIds(ids: readonly string[]) {
    const charges = await this.prisma.charges.findMany({ where: { id: { in: [...ids] } } });
    return ids.map(id => charges.find(charge => charge.id === id));
  }

  public getChargeByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchChargesByIds(keys),
  );

  private async batchChargesByTransactionIds(transactionIds: readonly string[]) {
    // A LEFT JOIN with the transaction's id in front of the charge's columns: no relation in the
    // Prisma schema, and a transaction whose charge is hidden still yields its (empty) row.
    const charges = await rows<IGetChargesByTransactionIdsResult>(
      this.db,
      Prisma.sql`
        SELECT t.id AS transaction_id, c.* FROM accounter_schema.transactions t
        LEFT JOIN accounter_schema.charges c
          ON t.charge_id = c.id
        WHERE t.id IN (${Prisma.join(transactionIds)})`,
    );
    charges.map(c => this.getChargeByIdLoader.prime(c.id, c));
    return transactionIds.map(id => charges.find(charge => charge.transaction_id === id));
  }

  public getChargeByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchChargesByTransactionIds(transactionIds),
    { cache: false },
  );

  public async getChargesByMissingRequiredInfo() {
    // One row per (charge, tag) pair, as the join gives them: a charge without a description
    // comes once per tag it has.
    const charges = await rows<ChargeRow>(
      this.db,
      Prisma.sql`
        SELECT c.*
        FROM accounter_schema.charges c
        LEFT JOIN accounter_schema.charge_tags t
          ON t.charge_id = c.id
        WHERE c.user_description IS NULL
        OR t.tag_id IS NULL`,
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
    if (params.chargeId == null) {
      // `WHERE id = NULL` matched nothing.
      return undefined;
    }
    // updateManyAndReturn rather than update: a charge that does not exist (or is not visible)
    // yields no row instead of throwing.
    const [newCharge] = await this.prisma.charges.updateManyAndReturn({
      where: { id: params.chargeId },
      data: chargeUpdates(params),
    });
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
    const charges = await this.prisma.charges.updateManyAndReturn({
      // A null id matched nothing in `id IN (...)`.
      where: { id: { in: params.chargeIds.filter((id): id is string => !!id) } },
      data: chargeUpdates(params),
    });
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
    // One statement for the whole list, read position by position: the Client API updates many
    // rows only to the same values, so this stays SQL.
    const { chargeIds, userDescriptions, types } = params as IUpdateChargesDescriptionAndTypeParams;
    const charges = await rows<ChargeRow>(
      this.db,
      Prisma.sql`
        UPDATE accounter_schema.charges c
        SET
          user_description = COALESCE(u.user_description, c.user_description),
          type = COALESCE(u.type, c.type)
        FROM unnest(
          ${chargeIds ?? null}::uuid[],
          ${userDescriptions ?? null}::text[],
          ${types ?? null}::accounter_schema.charge_type[]
        ) AS u(id, user_description, type)
        WHERE c.id = u.id
        RETURNING c.*`,
    );
    for (const charge of charges) {
      this.getChargeByIdLoader.prime(charge.id, charge);
    }
    return charges;
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    await this.auth.canWriteCharge();

    if (params.chargeId == null) {
      return undefined;
    }
    const [newCharge] = await this.prisma.charges.updateManyAndReturn({
      where: { id: params.chargeId },
      // A null status is written as null, as the old statement did (the column refuses it).
      data: { accountant_status: params.accountantStatus as accountant_status },
    });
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
    // On the caller's connection when it passes one (its transaction), else on this.db.
    const prisma = dbConnection ? prismaOn(dbConnection) : this.prisma;
    const newCharge = await prisma.charges.create({
      data: {
        owner_id: fullParams.ownerId as string,
        type: fullParams.type as charge_type | null | undefined,
        accountant_status: fullParams.accountantStatus as accountant_status,
        user_description: fullParams.userDescription as string | null,
        tax_category_id: fullParams.taxCategoryId as string | null | undefined,
        optional_vat: fullParams.optionalVAT as boolean,
        documents_optional_flag: fullParams.optionalDocuments as boolean,
        is_property: fullParams.isProperty as boolean,
      },
    });
    this.getChargeByIdLoader.prime(newCharge.id, newCharge);
    return newCharge;
  }

  public getChargesByFilters(params: IGetAdjustedChargesByFiltersParams) {
    // A list filter is set when it has an entry; the list itself goes to SQL as given.
    const list = <T>(values: readonly T[] | null | undefined, set: boolean) =>
      set ? (values as readonly T[]) : null;
    const freeText = normalizeSearchText(params.freeText);
    const excludedFreeText = normalizeSearchText(params.excludedFreeText);
    // The old statement read `{ asc: false, sortColumn: 'event_date', ...params }`, so an
    // explicit null or undefined in params overrides the default; kept that way.
    const sort = { asc: false, sortColumn: 'event_date', ...params };

    // A value in both an include and its exclude list is dropped: the predicates are ANDed in
    // SQL, so exclude wins.
    const query = chargesByFiltersQuery({
      ownerIds: list(params.ownerIds, !!params.ownerIds?.filter(Boolean).length),
      ids: list(params.IDs, !!params.IDs?.length),
      // Normalized here rather than at the callers: this is the single chokepoint in front of
      // the SQL, and several resolvers build these params independently.
      freeText,
      freeTextNumeric: toNumericSearchText(freeText),
      excludedFreeText,
      excludedFreeTextNumeric: toNumericSearchText(excludedFreeText),
      businessIds: list(params.businessIds, !!params.businessIds?.filter(Boolean).length),
      excludedBusinessIds: list(
        params.excludedBusinessIds,
        !!params.excludedBusinessIds?.filter(Boolean).length,
      ),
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
      accountantStatuses: list(
        params.accountantStatuses as accountant_status[] | null | undefined,
        !!params.accountantStatuses?.length,
      ),
      tags: list(params.tags, !!params.tags?.length),
      excludedTags: list(params.excludedTags, !!params.excludedTags?.length),
      withoutTags: params.withoutTags ?? false,
      businessTripIds: list(
        params.businessTripIds,
        !!params.businessTripIds?.filter(Boolean).length,
      ),
      accountIds: list(params.accountIds, !!params.accountIds?.filter(Boolean).length),
      excludedAccountIds: list(
        params.excludedAccountIds,
        !!params.excludedAccountIds?.filter(Boolean).length,
      ),
      withMissingCounterparty: params.withMissingCounterparty ?? false,
      missingInfo: list(params.missingInfo, !!params.missingInfo?.length),
      dividendPaymentBusinessIds: DIVIDEND_PAYMENT_BUSINESS_IDS,
      asc: sort.asc,
      sortColumn: sort.sortColumn,
      // Unset means every matching charge; only the paged lists pass these.
      limit: params.limit ?? null,
      offset: params.offset ?? null,
    });
    return rows<IGetChargesByFiltersResult>(this.db, query).then(charges => {
      // The enriched rows are supersets of the plain charge rows — prime the
      // by-id loader so field-resolver helpers don't re-fetch the same charges.
      charges.map(charge => this.getChargeByIdLoader.prime(charge.id, charge));
      return charges;
    });
  }

  public async getSimilarCharges(params: IGetSimilarChargesParams) {
    try {
      return rows<ChargeRow>(this.db, similarChargesQuery(params)) as Promise<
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

    await this.prisma.charges.deleteMany({ where: { id: { in: chargeIds } } });
    // The old statement returned its (empty) row list; callers get the same.
    return [] as IDeleteChargesByIdsResult[];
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
