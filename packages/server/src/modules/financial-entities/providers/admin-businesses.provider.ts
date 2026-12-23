import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { adminBusinessUpdateSchema } from '../helpers/admin-businesses.helper.js';
import type {
  IGetAdminBusinessesByIdsQuery,
  IGetAllAdminBusinessesQuery,
  IGetAllAdminBusinessesResult,
  IInsertAdminBusinessQuery,
  IUpdateAdminBusinessesParams,
  IUpdateAdminBusinessesQuery,
  IUpdateAdminBusinessesResult,
} from '../types.js';

const getAdminBusinessesByIds = sql<IGetAdminBusinessesByIdsQuery>`
    SELECT ab.*, f.name, b.vat_number
    FROM accounter_schema.businesses_admin ab
    INNER JOIN accounter_schema.businesses b
      USING (id)
    INNER JOIN accounter_schema.financial_entities f
      USING (id)
    WHERE ab.id IN $$ids;`;

const getAllAdminBusinesses = sql<IGetAllAdminBusinessesQuery>`
    SELECT ab.*, f.name, b.vat_number
    FROM accounter_schema.businesses_admin ab
    INNER JOIN accounter_schema.businesses b
      USING (id)
    INNER JOIN accounter_schema.financial_entities f
      USING (id)
    INNER JOIN accounter_schema.financial_entities fe
      USING (id);`;

// For the free-text columns (tax_*, fax, occupation_description, mailing_address, books_address) and
// the 6111 header columns (industry_code, business_type, reporting_method, accounting_method,
// accounting_system), a NULL parameter keeps the stored value and an empty string clears it. vc_investment_year can be
// cleared too, so a NULL there is a value: $setVcInvestmentYear says whether to write it.
const updateAdminBusinesses = sql<IUpdateAdminBusinessesQuery>`
    UPDATE accounter_schema.businesses_admin
    SET
    registration_date = COALESCE(
      $registrationDate,
      registration_date
    ),
    company_tax_id = COALESCE(
      $companyTaxId,
      company_tax_id
    ),
    advance_tax_rates = COALESCE(
      $advanceTaxRates,
      advance_tax_rates
    ),
    tax_advances_ids = COALESCE(
      $taxAdvancesIds,
      tax_advances_ids
    ),
    social_security_employer_ids = COALESCE(
      $socialSecurityEmployerIds,
      social_security_employer_ids
    ),
    withholding_tax_annual_ids = COALESCE(
      $withholdingTaxAnnualIds,
      withholding_tax_annual_ids
    ),
    tax_assessing_office = CASE
      WHEN $taxAssessingOffice::TEXT IS NULL THEN tax_assessing_office
      ELSE NULLIF($taxAssessingOffice, '')
    END,
    tax_representative_name = CASE
      WHEN $taxRepresentativeName::TEXT IS NULL THEN tax_representative_name
      ELSE NULLIF($taxRepresentativeName, '')
    END,
    tax_representative_license = CASE
      WHEN $taxRepresentativeLicense::TEXT IS NULL THEN tax_representative_license
      ELSE NULLIF($taxRepresentativeLicense, '')
    END,
    vc_investment_year = CASE
      WHEN $setVcInvestmentYear::BOOLEAN THEN $vcInvestmentYear::INTEGER
      ELSE vc_investment_year
    END,
    fax = CASE
      WHEN $fax::TEXT IS NULL THEN fax
      ELSE NULLIF($fax, '')
    END,
    occupation_description = CASE
      WHEN $occupationDescription::TEXT IS NULL THEN occupation_description
      ELSE NULLIF($occupationDescription, '')
    END,
    mailing_address = CASE
      WHEN $mailingAddress::TEXT IS NULL THEN mailing_address
      ELSE NULLIF($mailingAddress, '')
    END,
    books_address = CASE
      WHEN $booksAddress::TEXT IS NULL THEN books_address
      ELSE NULLIF($booksAddress, '')
    END,
    industry_code = CASE
      WHEN $industryCode::TEXT IS NULL THEN industry_code
      ELSE NULLIF($industryCode, '')
    END,
    business_type = CASE
      WHEN $businessType::TEXT IS NULL THEN business_type
      ELSE NULLIF($businessType, '')
    END,
    reporting_method = CASE
      WHEN $reportingMethod::TEXT IS NULL THEN reporting_method
      ELSE NULLIF($reportingMethod, '')
    END,
    accounting_method = CASE
      WHEN $accountingMethod::TEXT IS NULL THEN accounting_method
      ELSE NULLIF($accountingMethod, '')
    END,
    accounting_system = CASE
      WHEN $accountingSystem::TEXT IS NULL THEN accounting_system
      ELSE NULLIF($accountingSystem, '')
    END
    WHERE
      id = $id
    RETURNING *;`;

const insertAdminBusiness = sql<IInsertAdminBusinessQuery>`
  INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($id!, $id!) ON CONFLICT (id) DO NOTHING;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AdminBusinessesProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchAdminBusinessesByIds(ids: readonly string[]) {
    const uniqueIds = [...new Set(ids)];
    const adminBusinesses = await getAdminBusinessesByIds.run(
      {
        ids: uniqueIds,
      },
      this.db,
    );
    adminBusinesses.map(adminBusiness => {
      this.getAdminBusinessByIdLoader.prime(adminBusiness.id, adminBusiness);
    });
    return findByKeys(ids, adminBusinesses, admin => admin.id);
  }

  public getAdminBusinessByIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchAdminBusinessesByIds(ids),
  );

  private allAdminBusinessesPromise: Promise<IGetAllAdminBusinessesResult[]> | null = null;
  public getAllAdminBusinesses() {
    if (this.allAdminBusinessesPromise) {
      return this.allAdminBusinessesPromise;
    }
    this.allAdminBusinessesPromise = getAllAdminBusinesses
      .run(undefined, this.db)
      .then(adminBusinesses => {
        adminBusinesses.map(adminBusiness => {
          this.getAdminBusinessByIdLoader.prime(adminBusiness.id, adminBusiness);
        });
        return adminBusinesses;
      });
    return this.allAdminBusinessesPromise;
  }

  public async insertAdminBusiness(id: string, client?: PoolClient): Promise<void> {
    await insertAdminBusiness.run({ id }, client ?? this.db);
  }

  public async updateAdminBusiness(
    params: Omit<IUpdateAdminBusinessesParams, 'setVcInvestmentYear'>,
    client?: PoolClient,
  ): Promise<IUpdateAdminBusinessesResult> {
    const inputParams = adminBusinessUpdateSchema.parse(params);
    // undefined keeps the stored year; null (or a number) is written
    const [result] = await updateAdminBusinesses.run(
      { ...inputParams, setVcInvestmentYear: inputParams.vcInvestmentYear !== undefined },
      client ?? this.db,
    );
    this.clearCache();
    return result;
  }

  public clearCache() {
    this.allAdminBusinessesPromise = null;
    this.getAdminBusinessByIdLoader.clearAll();
  }
}
