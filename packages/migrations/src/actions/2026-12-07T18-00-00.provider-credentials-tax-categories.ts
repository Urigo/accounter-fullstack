import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Adds the tax categories a provider's document sync books to, next to
 * `provider_credentials.business_id`. Like the business, they differ per tenant and are not
 * secrets, so they live on the integration row rather than inside its encrypted payload:
 *
 * - `prepaid_credits_tax_category_id`: the asset account prepaid credits bought from the provider
 *   are held in (e.g. Deel prepaid billing credits).
 * - `fees_tax_category_id`: the expense account of the provider's fees, which credits the
 *   provider grants are a discount on.
 *
 * Both start empty, and a sync books nothing to a category that is not set. The foreign keys are
 * declared inline on the new columns, which hold no values yet, so no rows are validated or updated.
 */
export default {
  name: '2026-12-07T12-00-00.provider-credentials-tax-categories.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.provider_credentials
      ADD COLUMN IF NOT EXISTS prepaid_credits_tax_category_id UUID NULL
        REFERENCES accounter_schema.tax_categories (id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS fees_tax_category_id UUID NULL
        REFERENCES accounter_schema.tax_categories (id) ON DELETE SET NULL;

    COMMENT ON COLUMN accounter_schema.provider_credentials.prepaid_credits_tax_category_id IS
      'The asset account prepaid credits bought from the provider are held in. NULL books no credits';
    COMMENT ON COLUMN accounter_schema.provider_credentials.fees_tax_category_id IS
      'The expense account of the provider''s fees, which credits the provider grants are a discount on. NULL books no granted credits';
  `,
} satisfies MigrationExecutor;
