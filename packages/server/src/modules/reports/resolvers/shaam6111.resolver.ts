import { GraphQLError } from 'graphql';
import { encodeReportFile, generateReport, ValidationError } from '@accounter/shaam6111-generator';
import { errorSimplifier } from '../../../shared/errors.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { resolveReport1214Owner } from '../../report-1214/helpers/owner.helper.js';
import { isOverridableTaxAdjustmentCode } from '../helpers/shaam6111-computation.helper.js';
import {
  loadShaam6111FormDetails,
  shaam6111OfficialForm,
} from '../helpers/shaam6111-official-form.helper.js';
import {
  convertLocalReportDataToShaam6111ReportData,
  getShaam6111Data,
  SHAAM_6111_FILE_NAME,
  validateShaam6111Report,
} from '../helpers/shaam6111.helper.js';
import { fileContentHash } from '../helpers/tax-form-signature.helper.js';
import {
  Shaam6111SettingsProvider,
  type Shaam6111HeaderSettings,
} from '../providers/shaam6111-settings.provider.js';
import type { ReportsModule } from '../types.js';

export const shaam6111Resolvers: ReportsModule.Resolvers = {
  Query: {
    shaam6111: async (_, { year, businessId: requestedBusinessId }, { injector }) => {
      // Per-business report: a requested business must be within the read scope;
      // default to the request's primary business otherwise.
      let businessId: string;
      if (requestedBusinessId) {
        // Validates the id is within the read scope (throws otherwise).
        await injector.get(ScopeProvider).getReadScope([requestedBusinessId]);
        // Postgres returns ids in lowercase, and owners are matched by id below
        businessId = requestedBusinessId.toLowerCase();
      } else {
        const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
        businessId = ownerId;
      }
      const { reportData, companyName, issues, taxAdjustmentOverrides } = await getShaam6111Data(
        injector,
        businessId,
        year,
      );

      return {
        businessId,
        reportData,
        companyName,
        issues,
        taxAdjustmentOverrides,
      };
    },
  },
  Mutation: {
    updateShaam6111Settings: async (
      _,
      { year, businessId: requestedBusinessId, header, taxAdjustmentOverrides },
      { injector },
    ) => {
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new GraphQLError(`Invalid year: ${year}`);
      }
      const businessId =
        requestedBusinessId ??
        (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId;

      let overrides: Record<string, number> | null = null;
      if (taxAdjustmentOverrides) {
        overrides = {};
        for (const { code, amount } of taxAdjustmentOverrides) {
          if (!isOverridableTaxAdjustmentCode(code)) {
            throw new GraphQLError(`Tax-adjustment line ${code} can't take a manual amount`);
          }
          overrides[code] = amount;
        }
      }

      let headerSettings: Shaam6111HeaderSettings | null = null;
      if (header) {
        // a field the input names is stored, `null` (or '') unsetting it for this year; fields it
        // leaves out keep what the year has, or come from earlier years
        headerSettings = Object.fromEntries(
          Object.entries(header)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, value === '' ? null : value]),
        ) as Shaam6111HeaderSettings;
      }

      await injector.get(Shaam6111SettingsProvider).updateSettings({
        ownerId: businessId,
        year,
        header: headerSettings,
        taxAdjustmentOverrides: overrides,
      });
      return true;
    },
  },
  Shaam6111Report: {
    id: ({ reportData }) => {
      return `shaam6111-${reportData.header.idNumber}-${reportData.header.taxYear}`;
    },
    business: ({ businessId }, _, context) => {
      return context.injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(businessId)
        .then(business => {
          if (!business) {
            throw new GraphQLError(`Report business not found (ID: ${businessId})`);
          }
          return business;
        });
    },
    data: ({ reportData }) => reportData,
    file: ({ businessId, reportData, issues }) => {
      const validationFailed = () =>
        new GraphQLError(
          'The 6111 report does not pass SHAAM validation; see the report validation issues',
          { extensions: { code: 'SHAAM6111_VALIDATION_FAILED' } },
        );
      // the report's own blocking issues (validation.isValid) block the file like SHAAM's rules,
      // which the generator checks below
      if (issues.some(issue => issue.severity === 'ERROR')) {
        throw validationFailed();
      }
      const adjustedReportData = convertLocalReportDataToShaam6111ReportData(reportData);
      let reportContent: string;
      try {
        reportContent = generateReport(adjustedReportData, true);
      } catch (error) {
        if (error instanceof ValidationError) {
          throw validationFailed();
        }
        throw error;
      }
      const bytes = encodeReportFile(reportContent);
      return {
        businessId,
        year: parseInt(reportData.header.taxYear, 10),
        reportContent,
        bytes,
        fileName: SHAAM_6111_FILE_NAME,
        contentHash: fileContentHash(bytes),
        generatedAt: new Date(),
      };
    },
    validation: ({ reportData, issues }) => validateShaam6111Report(reportData, issues),
    year: ({ reportData }) => parseInt(reportData.header.taxYear, 10),
    taxAdjustmentOverrides: ({ taxAdjustmentOverrides }) =>
      Object.entries(taxAdjustmentOverrides)
        .map(([code, amount]) => ({ code: Number(code), amount }))
        .sort((a, b) => a.code - b.code),
  },
  Shaam6111File: {
    // the content is part of the id: a client that caches by id never pairs the hash or the form of
    // one file with the bytes of another
    id: file => `shaam6111-${file.businessId}-${file.year}-file-${file.contentHash}`,
    diffContent: () => '', // TODO: implement diff content
    encodedContent: file => Buffer.from(file.bytes).toString('base64'),
    formForSignature: async (file, _, { injector }) => {
      try {
        // the form names who prepared the return, from the year's form 1214 details: it asks for
        // the role in the business that they ask for
        const ownerId = await resolveReport1214Owner(injector, file.businessId, 'read');
        const details = await loadShaam6111FormDetails(injector, ownerId, file.year);
        return await shaam6111OfficialForm(file, details);
      } catch (error) {
        throw errorSimplifier(`Failed to fill in the official form 6111 of ${file.year}`, error);
      }
    },
  },
  Shaam6111Data: {
    id: reportData => `shaam6111-${reportData.header.idNumber}-${reportData.header.taxYear}-file`,
    header: reportData => {
      return {
        taxFileNumber: reportData.header.taxFileNumber,
        taxYear: reportData.header.taxYear,
        idNumber: reportData.header.idNumber,
        vatFileNumber: reportData.header.vatFileNumber,
        withholdingTaxFileNumber: reportData.header.withholdingTaxFileNumber,
        industryCode: reportData.header.industryCode,
        businessDescription: reportData.header.businessDescription,
        businessType: reportData.header.businessType,
        reportingMethod: reportData.header.reportingMethod,
        accountingMethod: reportData.header.accountingMethod,
        accountingSystem: reportData.header.accountingSystem,
        isPartnership: reportData.header.isPartnership,
        includesProfitLoss: reportData.header.includesProfitLoss,
        includesTaxAdjustment: reportData.header.includesTaxAdjustment,
        includesBalanceSheet: reportData.header.includesBalanceSheet,
        profitLossEntryCount: reportData.header.profitLossEntryCount,
        taxAdjustmentEntryCount: reportData.header.taxAdjustmentEntryCount,
        balanceSheetEntryCount: reportData.header.balanceSheetEntryCount,
        ifrsImplementationYear: reportData.header.ifrsImplementationYear,
        ifrsReportingOption: reportData.header.ifrsReportingOption,
        softwareRegistrationNumber: reportData.header.softwareRegistrationNumber,
        partnershipCount: reportData.header.partnershipCount,
        partnershipProfitShare: reportData.header.partnershipProfitShare,
        currencyType: reportData.header.currencyType,
        auditOpinionType: reportData.header.auditOpinionType,
        amountsInThousands: reportData.header.amountsInThousands,
      };
    },
    profitAndLoss: reportData => reportData.profitAndLoss,
    taxAdjustment: reportData => reportData.taxAdjustment,
    balanceSheet: reportData => reportData.balanceSheet ?? null,
    individualOrCompany: reportData => reportData.individualOrCompany ?? null,
  },
};
