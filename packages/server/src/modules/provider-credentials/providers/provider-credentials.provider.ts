import { GraphQLError } from 'graphql';
import { Inject, Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { GreenInvoiceTokenCacheProvider } from '../../app-providers/green-invoice-token-cache.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { decryptCredential, encryptCredential } from '../helpers/encryption.js';
import {
  DeelPayloadSchema,
  GreenInvoicePayloadSchema,
  NetSuitePayloadSchema,
  type DeelPayload,
  type GreenInvoicePayload,
  type NetSuitePayload,
} from '../helpers/payload-schemas.js';
import {
  IDeleteProviderCredentialsQuery,
  IGetOwnTaxCategoryIdsQuery,
  IGetProviderCredentialPayloadQuery,
  IGetProviderStatusesQuery,
  IIsOwnBusinessQuery,
  ISetProviderBusinessQuery,
  ISetProviderTaxCategoriesQuery,
  IUpsertProviderCredentialsQuery,
} from '../types.js';

const PROVIDER_SCHEMAS = {
  green_invoice: GreenInvoicePayloadSchema,
  deel: DeelPayloadSchema,
  netsuite: NetSuitePayloadSchema,
} as const;

export type ProviderKey = keyof typeof PROVIDER_SCHEMAS;

export type ProviderStatus = {
  provider: string;
  configuredAt: string;
  /** The business entity that represents the provider in the tenant's books, if set */
  businessId: string | null;
  /** The asset tax category prepaid credits bought from the provider are held in, if set */
  prepaidCreditsTaxCategoryId: string | null;
  /** The tax category of the provider's fees, which credits it grants are a discount on, if set */
  feesTaxCategoryId: string | null;
};

/**
 * The tax categories a provider's sync books to. A field left out keeps its value; null clears it.
 */
export type ProviderTaxCategories = {
  prepaidCreditsTaxCategoryId?: string | null;
  feesTaxCategoryId?: string | null;
};

const upsertProviderCredentials = sql<IUpsertProviderCredentialsQuery>`
  INSERT INTO accounter_schema.provider_credentials (owner_id, provider, payload, business_id)
  VALUES (accounter_schema.get_current_business_id(), $provider!, $encrypted!, $businessId)
  ON CONFLICT (owner_id, provider) DO UPDATE SET
    payload = EXCLUDED.payload,
    business_id = COALESCE(EXCLUDED.business_id, provider_credentials.business_id),
    updated_at = now()
  RETURNING updated_at;`;

// a business id must belong to the tenant: reads (RLS) may reach sibling businesses in scope, and
// the FK check bypasses RLS altogether
const isOwnBusiness = sql<IIsOwnBusinessQuery>`
  SELECT EXISTS (
    SELECT 1
    FROM accounter_schema.businesses
    WHERE id = $businessId
      AND owner_id = accounter_schema.get_current_business_id()
  ) AS "isOwn!";`;

const setProviderBusiness = sql<ISetProviderBusinessQuery>`
  UPDATE accounter_schema.provider_credentials
  SET business_id = $businessId
  WHERE owner_id = accounter_schema.get_current_business_id()
    AND provider = $provider
    AND (
      $businessId::uuid IS NULL
      OR EXISTS (
        SELECT 1
        FROM accounter_schema.businesses
        WHERE id = $businessId
          AND owner_id = accounter_schema.get_current_business_id()
      )
    )
  RETURNING updated_at;`;

// like a business, a tax category must belong to the tenant
const getOwnTaxCategoryIds = sql<IGetOwnTaxCategoryIdsQuery>`
  SELECT id
  FROM accounter_schema.tax_categories
  WHERE id IN $$taxCategoryIds
    AND owner_id = accounter_schema.get_current_business_id();`;

// a category is written only when its flag is set, so a field left out keeps its value
const setProviderTaxCategories = sql<ISetProviderTaxCategoriesQuery>`
  UPDATE accounter_schema.provider_credentials
  SET
    prepaid_credits_tax_category_id = CASE
      WHEN $setPrepaidCredits!::boolean THEN $prepaidCreditsTaxCategoryId::uuid
      ELSE prepaid_credits_tax_category_id
    END,
    fees_tax_category_id = CASE
      WHEN $setFees!::boolean THEN $feesTaxCategoryId::uuid
      ELSE fees_tax_category_id
    END
  WHERE owner_id = accounter_schema.get_current_business_id()
    AND provider = $provider
  RETURNING updated_at;`;

const deleteProviderCredentials = sql<IDeleteProviderCredentialsQuery>`
  DELETE FROM accounter_schema.provider_credentials
  WHERE owner_id = accounter_schema.get_current_business_id()
    AND provider = $provider;`;

const getProviderStatuses = sql<IGetProviderStatusesQuery>`
  SELECT provider, updated_at, business_id, prepaid_credits_tax_category_id, fees_tax_category_id
  FROM accounter_schema.provider_credentials
  WHERE owner_id = accounter_schema.get_current_business_id();`;

const getProviderCredentialPayload = sql<IGetProviderCredentialPayloadQuery>`
  SELECT payload
  FROM accounter_schema.provider_credentials
  WHERE owner_id = accounter_schema.get_current_business_id()
    AND provider = $provider;`;

@Injectable({ scope: Scope.Operation, global: true })
export class ProviderCredentialsProvider {
  /** Statuses are read once per operation — ledger generation asks for them per document */
  private statusesPromise: Promise<ProviderStatus[]> | null = null;

  constructor(
    private db: TenantAwareDBClient,
    @Inject(ENVIRONMENT) private env: Environment,
    private greenInvoiceTokens: GreenInvoiceTokenCacheProvider,
  ) {}

  private get encryptionKey(): string {
    const key = this.env.credentialsEncryptionKey;
    if (!key) {
      throw new GraphQLError('Credentials encryption key is not configured', {
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
    }
    return key;
  }

  async setCredentials(
    provider: ProviderKey,
    payload: unknown,
    options: { businessId?: string | null } = {},
  ): Promise<Date | undefined> {
    const schema = PROVIDER_SCHEMAS[provider];
    const result = schema.safeParse(payload);
    if (!result.success) {
      throw new GraphQLError(`Invalid credentials for provider "${provider}"`, {
        extensions: { code: 'BAD_USER_INPUT', details: result.error.flatten() },
      });
    }

    const encrypted = encryptCredential(JSON.stringify(result.data), this.encryptionKey);
    if (options.businessId) {
      await this.assertOwnBusiness(options.businessId);
    }

    return this.evictingCachedToken(provider, () =>
      this.write(async () => {
        const credentials = await upsertProviderCredentials.run(
          { provider, encrypted, businessId: options.businessId ?? null },
          this.db,
        );
        return credentials[0]?.updated_at;
      }),
    );
  }

  /**
   * Set the business entity that represents the provider in the tenant's books, or clear it with
   * `null`. The provider must already be connected, and the business must belong to the tenant.
   */
  async setProviderBusiness(provider: ProviderKey, businessId: string | null): Promise<Date> {
    if (businessId) {
      await this.assertOwnBusiness(businessId);
    }
    const [row] = await this.write(() =>
      setProviderBusiness.run({ provider, businessId }, this.db),
    );
    if (!row?.updated_at) {
      throw new GraphQLError(
        `Provider "${provider}" is not connected — connect it before choosing its business`,
        { extensions: { code: 'NOT_FOUND' } },
      );
    }
    return row.updated_at;
  }

  /**
   * Set the tax categories the provider's sync books to (see `ProviderTaxCategories`). The provider
   * must already be connected, and each category must belong to the tenant.
   */
  async setProviderTaxCategories(
    provider: ProviderKey,
    taxCategories: ProviderTaxCategories,
  ): Promise<Date> {
    const { prepaidCreditsTaxCategoryId, feesTaxCategoryId } = taxCategories;
    await this.assertOwnTaxCategories(
      [prepaidCreditsTaxCategoryId, feesTaxCategoryId].filter((id): id is string => !!id),
    );
    const [row] = await this.write(() =>
      setProviderTaxCategories.run(
        {
          provider,
          setPrepaidCredits: prepaidCreditsTaxCategoryId !== undefined,
          prepaidCreditsTaxCategoryId: prepaidCreditsTaxCategoryId ?? null,
          setFees: feesTaxCategoryId !== undefined,
          feesTaxCategoryId: feesTaxCategoryId ?? null,
        },
        this.db,
      ),
    );
    if (!row?.updated_at) {
      throw new GraphQLError(
        `Provider "${provider}" is not connected — connect it before choosing its tax categories`,
        { extensions: { code: 'NOT_FOUND' } },
      );
    }
    return row.updated_at;
  }

  async deleteCredentials(provider: ProviderKey): Promise<void> {
    await this.evictingCachedToken(provider, () =>
      this.write(() => deleteProviderCredentials.run({ provider }, this.db)),
    );
  }

  /**
   * Run a write that replaces or removes the provider's credentials. For Green Invoice, the app-wide
   * token cache is then cleared, so the displaced API key and its token don't outlive the change.
   *
   * The whole cache is cleared, rather than the previous key looked up and evicted, because that
   * lookup can't be made atomic with the write: two overlapping changes (A→B, B→C) could both see A,
   * leaving B's token cached. Clearing after every committed write (writes commit immediately) needs
   * no lookup, and also advances the cache's epoch, so an SDK built from the old credentials stops
   * using the cache. The cost is one token request per tenant after a (rare) credential change.
   */
  private async evictingCachedToken<T>(provider: ProviderKey, run: () => Promise<T>): Promise<T> {
    const result = await run();
    if (provider === 'green_invoice') {
      this.greenInvoiceTokens.clear();
    }
    return result;
  }

  private async assertOwnBusiness(businessId: string): Promise<void> {
    const [row] = await isOwnBusiness.run({ businessId }, this.db);
    if (!row?.isOwn) {
      throw new GraphQLError(`Business [${businessId}] doesn't belong to this workspace`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
  }

  private async assertOwnTaxCategories(taxCategoryIds: string[]): Promise<void> {
    const ids = [...new Set(taxCategoryIds)];
    if (ids.length === 0) {
      return;
    }
    const rows = await getOwnTaxCategoryIds.run({ taxCategoryIds: ids }, this.db);
    const ownIds = new Set(rows.map(row => row.id));
    const foreignId = ids.find(id => !ownIds.has(id));
    if (foreignId) {
      throw new GraphQLError(`Tax category [${foreignId}] doesn't belong to this workspace`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
  }

  /**
   * Run a write, dropping the memoized statuses both before and after it: a read that starts while
   * the write is in flight would otherwise cache the pre-write rows for the rest of the operation.
   */
  private async write<T>(run: () => Promise<T>): Promise<T> {
    this.statusesPromise = null;
    try {
      return await run();
    } finally {
      this.statusesPromise = null;
    }
  }

  getProviderStatuses(): Promise<ProviderStatus[]> {
    this.statusesPromise ??= getProviderStatuses
      .run(undefined, this.db)
      .then(rows =>
        rows.map(row => ({
          provider: row.provider!,
          configuredAt: row.updated_at!.toISOString(),
          businessId: row.business_id ?? null,
          prepaidCreditsTaxCategoryId: row.prepaid_credits_tax_category_id ?? null,
          feesTaxCategoryId: row.fees_tax_category_id ?? null,
        })),
      )
      .catch(error => {
        this.statusesPromise = null;
        throw error;
      });
    return this.statusesPromise;
  }

  async getGreenInvoiceCredentials(): Promise<GreenInvoicePayload | null> {
    return this._getDecrypted<GreenInvoicePayload>('green_invoice', GreenInvoicePayloadSchema);
  }

  async getDeelCredentials(): Promise<DeelPayload | null> {
    return this._getDecrypted<DeelPayload>('deel', DeelPayloadSchema);
  }

  async getNetSuiteCredentials(): Promise<NetSuitePayload | null> {
    return this._getDecrypted<NetSuitePayload>('netsuite', NetSuitePayloadSchema);
  }

  private async _getDecrypted<T>(
    provider: ProviderKey,
    schema: { parse: (v: unknown) => T },
  ): Promise<T | null> {
    const rows = await getProviderCredentialPayload.run({ provider }, this.db);
    if (rows.length === 0) return null;
    try {
      const plaintext = decryptCredential(rows[0].payload!, this.encryptionKey);
      return schema.parse(JSON.parse(plaintext));
    } catch (err) {
      console.error(
        `[ProviderCredentialsProvider] Failed to decrypt/parse "${provider}" credentials: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new GraphQLError('Failed to retrieve provider credentials', {
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
    }
  }
}
