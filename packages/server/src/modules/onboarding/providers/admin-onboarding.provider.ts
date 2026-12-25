import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { makeUUID } from '../../../shared/helpers/deterministic-uuid.js';
import { assertRoleCanBeGranted } from '../../../shared/helpers/read-only-role.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { normalizeEmail } from '../../auth/helpers/caller-email.helper.js';
import { Auth0ManagementProvider } from '../../auth/providers/auth0-management.provider.js';
import { BusinessUsersProvider } from '../../auth/providers/business-users.provider.js';
import { InvitationsProvider } from '../../auth/providers/invitations.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { getCountryByCode, seedCountries } from '../../countries/helpers/seed-countries.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { EntityEnsureProvider } from '../../financial-entities/providers/entity-ensure.provider.js';
import { workspaceRequestOwnerMismatchError } from '../helpers/workspace-request.helper.js';
import type {
  IExpireActiveInvitationsQuery,
  IGetBootstrapBusinessQuery,
  IGetBootstrapBusinessResult,
  IGetBootstrapContextQuery,
  IGetExistingTenantQuery,
  ILockTenantIdQuery,
  ISetRlsContextQuery,
  ISetSelfOwnerQuery,
} from '../types.js';
import { AdminWorkspaceRequestsProvider } from './admin-workspace-requests.provider.js';

export interface BootstrapClientInput {
  businessName: string;
  governmentId: string;
  registrationDate: TimelessDateString;
  countryCode: string;
  locality?: string | null;
  /**
   * @deprecated the business has one start date, `registrationDate`. Accepted only when it equals
   * `registrationDate`.
   */
  dateEstablished?: string | null;
  initialAccounterYear?: number | null;
  ownerEmail: string;
  ownerRole: string;
  /**
   * The open workspace request this tenant answers. The owner must be its requester; creating
   * the tenant approves the request and links the two.
   */
  workspaceRequestId?: string | null;
}

export interface BootstrapClientResult {
  adminEntityId: string;
  invitationToken: string;
  business: IGetBootstrapBusinessResult;
  adminContext: AdminContext;
}

const setRlsContext = sql<ISetRlsContextQuery>`
  SELECT set_config('app.current_business_id', $businessId, true) as "current_business_id",
         set_config('app.current_business_scope', ARRAY[$businessId]::text, true) as "current_business_scope";
`;

// Serializes concurrent creates of the same tenant id until the transaction ends.
const lockTenantId = sql<ILockTenantIdQuery>`
  SELECT pg_advisory_xact_lock(hashtextextended($id!::text, 0)) IS NULL AS locked;
`;

const getExistingTenant = sql<IGetExistingTenantQuery>`
  SELECT id FROM accounter_schema.businesses_admin WHERE id = $id!;
`;

const setSelfOwner = sql<ISetSelfOwnerQuery>`
  UPDATE accounter_schema.financial_entities
  SET owner_id = $id
  WHERE id = $id;
`;

const getBootstrapBusiness = sql<IGetBootstrapBusinessQuery>`
  SELECT fe.*, b.vat_number, b.hebrew_name, b.address, b.address_hebrew, b.email,
         b.website, b.phone_number, b.country, b.no_invoices_required, b.suggestion_data,
         b.can_settle_with_receipt, b.exempt_dealer, b.optional_vat,
         b.pcn874_record_type_override, b.city, b.zip_code,
         b.related_party_relation, b.rnd_role
  FROM accounter_schema.businesses b
  INNER JOIN accounter_schema.financial_entities fe USING (id)
  WHERE b.id = $id;
`;

// Same row shape as AdminContextProvider's getAdminContexts
const getBootstrapContext = sql<IGetBootstrapContextQuery>`
  SELECT *
  FROM accounter_schema.businesses_admin
  WHERE id = $ownerId
    AND default_tax_category_id IS NOT NULL;
`;

const expireActiveInvitations = sql<IExpireActiveInvitationsQuery>`
  UPDATE accounter_schema.invitations
  SET expires_at = NOW(), accepted_at = NOW()
  WHERE business_id = $businessId
    AND lower(email) = lower($email)
    AND accepted_at IS NULL
    AND expires_at > NOW();
`;

@Injectable({ scope: Scope.Operation })
export class AdminOnboardingProvider {
  constructor(
    private db: TenantAwareDBClient,
    private entityEnsure: EntityEnsureProvider,
    private adminContextProvider: AdminContextProvider,
    private businessUsersProvider: BusinessUsersProvider,
    private adminBusinessesProvider: AdminBusinessesProvider,
    private auth0Management: Auth0ManagementProvider,
    private invitationsProvider: InvitationsProvider,
    private superAdminProvider: SuperAdminProvider,
    private workspaceRequestsProvider: AdminWorkspaceRequestsProvider,
  ) {}

  async bootstrapNewClient(input: BootstrapClientInput): Promise<BootstrapClientResult> {
    const superAdmin = await this.superAdminProvider.requireSuperAdmin();
    // `ownerRole` is free text. Checked before anything is created, here and at Auth0: the
    // providers that write the membership and the invitation refuse the same roles, but by then
    // the invited user may exist.
    assertRoleCanBeGranted(input.ownerRole);

    return this.db.transaction(async client => {
      const {
        businessName,
        governmentId: rawGovernmentId,
        registrationDate,
        countryCode,
        locality,
        dateEstablished,
        initialAccounterYear,
        ownerEmail,
        ownerRole,
        workspaceRequestId,
      } = input;

      // The admin record exposes both as non-null, and every report keyed on the business needs
      // them, so a tenant is never created without them.
      const governmentId = rawGovernmentId.trim();
      if (!governmentId) {
        throw new GraphQLError('A government ID is required to create a business', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      // `dateEstablished` and `registrationDate` are stored as one date. A caller that still sends
      // both gets an error rather than one of them silently dropped.
      if (dateEstablished && dateEstablished !== registrationDate) {
        throw new GraphQLError(
          'dateEstablished is deprecated: a business has one start date, registrationDate. Omit dateEstablished, or send the same date in both.',
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      }

      // A tenant created for a workspace request is for the person who asked: the request is
      // locked until this transaction ends, so it cannot be approved twice or declined meanwhile,
      // and the owner has to be its requester, or the invitation would go to somebody else while
      // the requester is told they were approved.
      const workspaceRequest = workspaceRequestId
        ? await this.workspaceRequestsProvider.lockOpenRequest(workspaceRequestId, client)
        : null;
      if (workspaceRequest && normalizeEmail(ownerEmail) !== workspaceRequest.email) {
        throw workspaceRequestOwnerMismatchError(workspaceRequest.email);
      }
      // The address the invitation is matched by when the requester claims it.
      const invitedEmail = workspaceRequest?.email ?? ownerEmail;

      // 0. Ensure country reference data (no RLS on countries table). The whole list, not only
      // the tenant's own country: the table is what `businesses.country` references and what
      // the country pickers read, and nothing else fills it on a database that was never
      // seeded by script. Without it the tenant could not record a foreign business.
      await seedCountries(client);
      // A code outside the CountryCode enum still gets its row, as before.
      await this.entityEnsure.ensureCountry(
        countryCode,
        getCountryByCode(countryCode)?.name ?? countryCode,
        client,
      );

      // 1. Determine the new admin entity's deterministic ID so we can set RLS context before inserting
      const adminEntityId = makeUUID('business', businessName);

      // Set RLS context — needed for all inserts via the tenant_isolation policy
      await setRlsContext.run({ businessId: adminEntityId }, client);

      // The id comes from the name, so a second tenant with the same name is the first one. Every
      // insert below would then quietly keep the existing rows, and the new owner would be invited
      // into the existing tenant. Refuse instead. The lock makes two concurrent creates of the same
      // name take turns, so the second one sees the first one's row.
      await lockTenantId.run({ id: adminEntityId }, client);
      const [existingTenant] = await getExistingTenant.run({ id: adminEntityId }, client);
      if (existingTenant) {
        throw new GraphQLError(`A tenant named "${businessName}" already exists`, {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      // Insert financial_entity with owner_id=NULL first (allow_bootstrap_root policy allows
      // id = current_business_id). Then insert businesses, then update owner_id to self.
      await this.entityEnsure.ensureFinancialEntity(
        {
          id: adminEntityId,
          name: businessName,
          type: 'business',
        },
        client,
      );

      await this.entityEnsure.ensureBusinessForEntity(
        adminEntityId,
        {
          ownerId: adminEntityId,
          country: countryCode,
          governmentId,
        },
        client,
      );

      // Update owner_id to self (allow_bootstrap_owner_update RLS policy permits this)
      await setSelfOwner.run({ id: adminEntityId }, client);

      // Register as an admin-managed business (required for business_users FK)
      await this.adminBusinessesProvider.insertAdminBusiness(adminEntityId, client);
      await this.adminBusinessesProvider.updateAdminBusiness(
        { id: adminEntityId, registrationDate },
        client,
      );

      // 2. Authority businesses
      const authorityBusinessIds: Record<string, string> = {};
      for (const name of ['VAT', 'Tax', 'Social Security']) {
        const { id } = await this.entityEnsure.ensureFinancialEntity(
          {
            name,
            type: 'business',
            ownerId: adminEntityId,
          },
          client,
        );
        authorityBusinessIds[name] = id;
        await this.entityEnsure.ensureBusinessForEntity(
          id,
          {
            isDocumentsOptional: true,
            ownerId: adminEntityId,
          },
          client,
        );
      }

      // 3. Authority tax categories
      const authorityTaxCategoryIds: Record<string, string> = {};
      for (const name of ['Input Vat', 'Output Vat', 'Property Output Vat', 'Tax Expenses']) {
        const { id } = await this.entityEnsure.ensureFinancialEntity(
          {
            name,
            type: 'tax_category',
            ownerId: adminEntityId,
          },
          client,
        );
        authorityTaxCategoryIds[name] = id;
        await this.entityEnsure.ensureTaxCategoryForEntity(id, { ownerId: adminEntityId }, client);
      }

      // 4. General tax categories
      const generalTaxCategoryIds: Record<string, string> = {};
      for (const name of [
        'DEFAULT (missing)',
        'Exchange Rates',
        'Income Exchange Rates',
        'Exchange Revaluation',
        'Fee',
        'General Fee',
        'Fine',
        'Untaxable Gifts',
        'Balance Cancellation',
        'Development Foreign',
        'Development Local',
        'Salary Excess Expenses',
      ]) {
        const { id } = await this.entityEnsure.ensureFinancialEntity(
          {
            name,
            type: 'tax_category',
            ownerId: adminEntityId,
          },
          client,
        );
        generalTaxCategoryIds[name] = id;
        await this.entityEnsure.ensureTaxCategoryForEntity(id, { ownerId: adminEntityId }, client);
      }

      // 5. Cross-year tax categories
      const crossYearTaxCategoryIds: Record<string, string> = {};
      for (const name of [
        'Expenses to Pay',
        'Expenses in Advance',
        'Income to Collect',
        'Income in Advance',
      ]) {
        const { id } = await this.entityEnsure.ensureFinancialEntity(
          {
            name,
            type: 'tax_category',
            ownerId: adminEntityId,
          },
          client,
        );
        crossYearTaxCategoryIds[name] = id;
        await this.entityEnsure.ensureTaxCategoryForEntity(id, { ownerId: adminEntityId }, client);
      }

      // 6. Admin context, on the admin business — dynamic column list, cannot use PgTyped
      const contextCols = {
        default_local_currency: 'ILS',
        default_fiat_currency_for_crypto_conversions: 'USD',
        locality: locality ?? 'ISR',
        default_tax_category_id: generalTaxCategoryIds['DEFAULT (missing)'],
        vat_business_id: authorityBusinessIds['VAT'],
        input_vat_tax_category_id: authorityTaxCategoryIds['Input Vat'],
        output_vat_tax_category_id: authorityTaxCategoryIds['Output Vat'],
        property_output_vat_tax_category_id: authorityTaxCategoryIds['Property Output Vat'],
        tax_business_id: authorityBusinessIds['Tax'],
        tax_expenses_tax_category_id: authorityTaxCategoryIds['Tax Expenses'],
        social_security_business_id: authorityBusinessIds['Social Security'],
        exchange_rate_tax_category_id: generalTaxCategoryIds['Exchange Rates'],
        income_exchange_rate_tax_category_id: generalTaxCategoryIds['Income Exchange Rates'],
        exchange_rate_revaluation_tax_category_id: generalTaxCategoryIds['Exchange Revaluation'],
        fee_tax_category_id: generalTaxCategoryIds['Fee'],
        general_fee_tax_category_id: generalTaxCategoryIds['General Fee'],
        fine_tax_category_id: generalTaxCategoryIds['Fine'],
        untaxable_gifts_tax_category_id: generalTaxCategoryIds['Untaxable Gifts'],
        balance_cancellation_tax_category_id: generalTaxCategoryIds['Balance Cancellation'],
        development_foreign_tax_category_id: generalTaxCategoryIds['Development Foreign'],
        development_local_tax_category_id: generalTaxCategoryIds['Development Local'],
        expenses_to_pay_tax_category_id: crossYearTaxCategoryIds['Expenses to Pay'],
        expenses_in_advance_tax_category_id: crossYearTaxCategoryIds['Expenses in Advance'],
        income_to_collect_tax_category_id: crossYearTaxCategoryIds['Income to Collect'],
        income_in_advance_tax_category_id: crossYearTaxCategoryIds['Income in Advance'],
        salary_excess_expenses_tax_category_id: generalTaxCategoryIds['Salary Excess Expenses'],
        ...(initialAccounterYear ? { initial_accounter_year: initialAccounterYear } : {}),
      };

      // Only where the business has no admin context yet: an existing one is left as it is.
      const assignments = Object.keys(contextCols)
        .map((column, i) => `${column} = $${i + 2}`)
        .join(', ');
      await client.query(
        `UPDATE accounter_schema.businesses_admin SET ${assignments} WHERE id = $1 AND default_tax_category_id IS NULL`,
        [adminEntityId, ...Object.values(contextCols)],
      );

      // 7. Create Auth0 user (blocked) + invitation
      // Expire any standing invitations so insertInvitation can create a fresh one
      await expireActiveInvitations.run({ businessId: adminEntityId, email: invitedEmail }, client);

      // Someone who sent a workspace request did it signed in, so their login exists and is the
      // one to invite: nothing is looked up in Auth0 by email, and no blocked placeholder user is
      // created beside the login they already use.
      const { userId: auth0UserId, created: auth0UserCreated } = workspaceRequest
        ? { userId: workspaceRequest.auth0UserId, created: false }
        : await this.auth0Management.createBlockedUser(ownerEmail);

      await this.businessUsersProvider.insertBusinessUser({
        userId: superAdmin.userId,
        auth0UserId: superAdmin.auth0UserId,
        roleId: ownerRole,
        ownerId: adminEntityId,
      });

      const { token: invitationToken } = await this.invitationsProvider.insertInvitation({
        email: invitedEmail,
        roleId: ownerRole,
        auth0UserId,
        auth0UserCreated,
        invitedByUserId: superAdmin.userId,
        ownerId: adminEntityId,
      });

      // The request is approved by the tenant it asked for, in the same transaction: a failure
      // above leaves it open, and a tenant is never left without its request marked.
      if (workspaceRequest) {
        await this.workspaceRequestsProvider.markApproved(
          workspaceRequest.id,
          adminEntityId,
          client,
        );
      }

      // 8. Fetch business and adminContext while RLS context is still set to adminEntityId
      const [businessResults, contextResults] = await Promise.all([
        getBootstrapBusiness.run({ id: adminEntityId }, client),
        getBootstrapContext.run({ ownerId: adminEntityId }, client),
      ]);

      const business = businessResults[0];
      if (!business) {
        throw new GraphQLError('Admin business not found after bootstrap', {
          extensions: { code: 'INTERNAL_SERVER_ERROR' },
        });
      }

      const rawContext = contextResults[0];
      if (!rawContext) {
        throw new GraphQLError('Admin context not found after bootstrap', {
          extensions: { code: 'INTERNAL_SERVER_ERROR' },
        });
      }

      const adminContext = this.adminContextProvider.normalizeContext(rawContext);

      return {
        adminEntityId,
        invitationToken,
        business,
        adminContext,
      };
    });
  }
}
