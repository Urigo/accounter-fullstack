import { GraphQLError } from 'graphql';
import type {
  AccountingMethod,
  AccountingSystem,
  BusinessType,
  ReportingMethod,
} from '../../../__generated__/types.js';
import {
  taxAdvancesRatesSchema,
  toClearableText,
  yearlyIdsSchema,
} from '../helpers/admin-businesses.helper.js';
import { AdminBusinessesProvider } from '../providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../providers/businesses.provider.js';
import type { FinancialEntitiesModule } from '../types.js';

export const adminBusinessesResolvers: FinancialEntitiesModule.Resolvers = {
  Query: {
    adminBusiness: async (_, { id }, { injector }) => {
      const adminBusiness = await injector
        .get(AdminBusinessesProvider)
        .getAdminBusinessByIdLoader.load(id);
      if (!adminBusiness) {
        throw new GraphQLError(`Admin business ID="${id}" not found`);
      }

      return adminBusiness;
    },
    allAdminBusinesses: async (_, __, { injector }) => {
      const adminBusinesses = await injector.get(AdminBusinessesProvider).getAllAdminBusinesses();

      return adminBusinesses;
    },
  },
  Mutation: {
    updateAdminBusiness: async (_, { businessId, fields }, { injector }) => {
      try {
        await injector.get(AdminBusinessesProvider).updateAdminBusiness({
          id: businessId,
          registrationDate: fields.registrationDate,
          companyTaxId: fields.withholdingTaxCompanyId,
          taxAdvancesIds: fields.taxAdvancesAnnualIds
            ? [...fields.taxAdvancesAnnualIds]
            : undefined,
          advanceTaxRates: fields.taxAdvancesRates ? [...fields.taxAdvancesRates] : undefined,
          withholdingTaxAnnualIds: fields.withholdingTaxAnnualIds
            ? [...fields.withholdingTaxAnnualIds]
            : undefined,
          socialSecurityEmployerIds: fields.socialSecurityEmployerIds
            ? [...fields.socialSecurityEmployerIds]
            : undefined,
          taxAssessingOffice: toClearableText(fields.taxAssessingOffice),
          taxRepresentativeName: toClearableText(fields.taxRepresentativeName),
          taxRepresentativeLicense: toClearableText(fields.taxRepresentativeLicense),
          vcInvestmentYear: fields.vcInvestmentYear,
          fax: toClearableText(fields.fax),
          occupationDescription: toClearableText(fields.occupationDescription),
          mailingAddress: toClearableText(fields.mailingAddress),
          booksAddress: toClearableText(fields.booksAddress),
          industryCode: toClearableText(fields.industryCode),
          businessType: toClearableText(fields.businessType),
          reportingMethod: toClearableText(fields.reportingMethod),
          accountingMethod: toClearableText(fields.accountingMethod),
          accountingSystem: toClearableText(fields.accountingSystem),
        });

        const updatedAdminBusiness = await injector
          .get(AdminBusinessesProvider)
          .getAdminBusinessByIdLoader.load(businessId);

        if (!updatedAdminBusiness) {
          throw new GraphQLError(`Error updating Admin business ID="${businessId}"`);
        }

        return updatedAdminBusiness;
      } catch (error) {
        const message = `Error updating Admin business ID="${businessId}"`;
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
    createAdminBusiness: () => {
      // TODO
      throw new Error('Not implemented yet');
    },
    deleteAdminBusiness: () => {
      // TODO
      throw new Error('Not implemented yet');
    },
  },
  AdminBusiness: {
    id: admin => admin.id,
    name: admin => admin.name,
    // Both are set when the admin business is created (`bootstrapNewClient` requires them), so a
    // missing value is a data error, not a state to render.
    governmentId: admin => {
      if (!admin.vat_number) {
        throw new GraphQLError(`Admin business ID="${admin.id}" has no VAT number`);
      }
      return admin.vat_number;
    },
    registrationDate: admin => {
      if (!admin.registration_date) {
        throw new GraphQLError(`Admin business ID="${admin.id}" has no registration date`);
      }
      return admin.registration_date;
    },
    business: async (admin, _, { injector }) => {
      const business = await injector.get(BusinessesProvider).getBusinessByIdLoader.load(admin.id);
      if (!business) {
        throw new GraphQLError(`Business ID="${admin.id}" not found`);
      }
      return business;
    },
    taxAdvancesAnnualIds: admin => yearlyIdsSchema.parse(admin.tax_advances_ids),
    taxAdvancesRates: admin => taxAdvancesRatesSchema.parse(admin.advance_tax_rates),
    withholdingTaxCompanyId: admin => admin.company_tax_id,
    withholdingTaxAnnualIds: admin => yearlyIdsSchema.parse(admin.withholding_tax_annual_ids),
    // Derived from the company tax ID; there is none to derive from until that is filled in.
    socialSecurityDeductionsId: admin =>
      admin.company_tax_id ? `${admin.company_tax_id}00` : null,
    socialSecurityEmployerIds: admin => yearlyIdsSchema.parse(admin.social_security_employer_ids),
    taxAssessingOffice: admin => admin.tax_assessing_office,
    taxRepresentativeName: admin => admin.tax_representative_name,
    taxRepresentativeLicense: admin => admin.tax_representative_license,
    vcInvestmentYear: admin => admin.vc_investment_year,
    fax: admin => admin.fax,
    occupationDescription: admin => admin.occupation_description,
    mailingAddress: admin => admin.mailing_address,
    booksAddress: admin => admin.books_address,
    industryCode: admin => admin.industry_code,
    businessType: admin => admin.business_type as BusinessType | null,
    reportingMethod: admin => admin.reporting_method as ReportingMethod | null,
    accountingMethod: admin => admin.accounting_method as AccountingMethod | null,
    accountingSystem: admin => admin.accounting_system as AccountingSystem | null,
  },
  LtdFinancialEntity: {
    adminInfo: async (parentBusiness, _, { injector }) => {
      const adminBusiness = await injector
        .get(AdminBusinessesProvider)
        .getAdminBusinessByIdLoader.load(parentBusiness.id);

      return adminBusiness ?? null;
    },
    isAdmin: async (parentBusiness, _, { injector }) => {
      const adminBusiness = await injector
        .get(AdminBusinessesProvider)
        .getAdminBusinessByIdLoader.load(parentBusiness.id);

      return !!adminBusiness;
    },
  },
};
