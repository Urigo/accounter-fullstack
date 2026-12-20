import { errorSimplifier } from '../../../shared/errors.js';
import { endOfTimelessYear, startOfTimelessYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { assertValidUsedInYear } from '../../financial-entities/helpers/used-in-year.helper.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { resolveReportIrsCodes } from '../../reports/helpers/shaam6111.helper.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';
import { buildAnnualAuditSetupChecks } from '../helpers/setup-checks.helper.js';
import { loadAnnualAuditSetupFacts } from '../helpers/setup-facts.helper.js';
import { buildSortCodeChecks } from '../helpers/sort-code-checks.helper.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';
import type { AnnualAuditModule } from '../types.js';

/**
 * The roles that may read the annual audit setup checks. The typeDefs' `@requiresAnyRole`
 * directive repeats this list as a literal and must be kept in sync with it.
 */
const ANNUAL_AUDIT_ROLES = ['business_owner', 'accountant'] as const;

export const annualAuditResolvers: AnnualAuditModule.Resolvers = {
  Query: {
    annualAuditOpeningBalanceStatus: async (_, { ownerId, year }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).getOpeningBalanceStatus(ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to get annual audit opening balance status for owner ${ownerId}, year ${year}`,
          error,
        );
      }
    },
    annualAuditSetupChecks: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        const facts = await loadAnnualAuditSetupFacts(injector, ownerId, year);
        const { status, items } = buildAnnualAuditSetupChecks(facts);
        return { ownerId, year, status, items: items.map(item => ({ ...item, ownerId, year })) };
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the annual audit setup checks for owner ${requestedOwnerId}, year ${year}`,
          error,
        );
      }
    },
    annualAuditSortCodeChecks: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      assertValidUsedInYear(year);
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        // the year's ledger by invoice date, and the accounts and sort codes the 6111 report reads
        const [ledgerRecords, accounts, sortCodes, adminContext] = await Promise.all([
          injector.get(LedgerProvider).getLedgerRecordsByDates({
            ownerId,
            fromDate: startOfTimelessYear(year),
            toDate: endOfTimelessYear(year),
          }),
          injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
          injector.get(SortCodesProvider).getAllSortCodes(),
          injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
        ]);
        const checks = buildSortCodeChecks({
          ledgerRecords,
          accountsById: new Map(accounts.map(account => [account.id, account])),
          irsCodeByEntity: resolveReportIrsCodes(accounts, sortCodes, {
            dividendTaxCategoryId: adminContext?.dividends.dividendTaxCategoryId ?? null,
          }),
          defaultTaxCategoryId: adminContext?.defaultTaxCategoryId ?? null,
        });
        const { defaultTaxCategory } = checks;
        return {
          id: `${ownerId}:${year}`,
          ownerId,
          year,
          ...checks,
          defaultTaxCategory: defaultTaxCategory && {
            ...defaultTaxCategory,
            id: `${ownerId}:${year}:${defaultTaxCategory.taxCategoryId}`,
          },
        };
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the annual audit sort code checks for owner ${requestedOwnerId}, year ${year}`,
          error,
        );
      }
    },
    annualAuditStepStatuses: async (_, { ownerId, year }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).getStepStatuses(ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to get annual audit step statuses for owner ${ownerId}, year ${year}`,
          error,
        );
      }
    },
  },
  Mutation: {
    setAnnualAuditStep03Status: async (_, { input }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).upsertStepStatus({
          ownerId: input.ownerId,
          year: input.year,
          stepId: '3',
          status: input.status,
          notes: input.notes,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to set annual audit step 03 status for owner ${input.ownerId}, year ${input.year}`,
          error,
        );
      }
    },
    setAnnualAuditStep09Status: async (_, { input }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).setStep09Status({
          ownerId: input.ownerId,
          year: input.year,
          templateName: input.templateName,
          reportType: input.reportType,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to set annual audit step 09 status for owner ${input.ownerId}, year ${input.year}`,
          error,
        );
      }
    },
    setAnnualAuditStepStatus: async (_, { input }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).upsertStepStatus({
          ownerId: input.ownerId,
          year: input.year,
          stepId: input.stepId,
          status: input.status,
          notes: input.notes,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to set annual audit step ${input.stepId} status for owner ${input.ownerId}, year ${input.year}`,
          error,
        );
      }
    },
    setAnnualAuditWorkingTemplate: async (_, { input }, { injector }) => {
      try {
        return await injector.get(AnnualAuditProvider).setWorkingTemplate({
          ownerId: input.ownerId,
          year: input.year,
          templateName: input.templateName,
          reportType: input.reportType,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to set annual audit working template for owner ${input.ownerId}, year ${input.year}`,
          error,
        );
      }
    },
  },
  AnnualAuditSetupChecks: {
    id: result => `${result.ownerId}:${result.year}`,
    ownerId: result => result.ownerId,
    year: result => result.year,
    status: result => result.status,
    items: result => result.items,
  },
  AnnualAuditSetupCheck: {
    id: check => `${check.ownerId}:${check.year}:${check.checkId}`,
  },
  AnnualAuditStepStatusInfo: {
    evidence: stepStatus => stepStatus.evidence ?? null,
  },
};
