import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { loadOwnerLedger } from '../../reports/helpers/annual-tax-data.helper.js';
import { netAmountsByFinancialEntity } from '../../reports/helpers/shaam6111-computation.helper.js';
import { reportIrsCodesAt } from '../../reports/helpers/shaam6111.helper.js';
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
      // the years form 6111 accepts: the check is meant to protect it
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new GraphQLError(`Invalid year ${year}: expected a tax year from 2000 to 2100`, {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        // the books up to the end of the year, with the accounts, sort codes and classification
        // history, as the 6111 report reads them
        const [
          { ledgerRecords, ledgerByYear, financialEntities, sortCodes, classificationTimeline },
          adminContext,
        ] = await Promise.all([
          loadOwnerLedger(injector, ownerId, year),
          injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
        ]);
        const checks = buildSortCodeChecks({
          yearLedgerRecords: ledgerByYear.get(year) ?? [],
          cumulativeNetByEntity: netAmountsByFinancialEntity(ledgerRecords),
          // each account's sort code and IRS code as classified in the audited year
          accountsById: new Map(
            classificationTimeline
              .entitiesAt(financialEntities, year)
              .map(account => [account.id, account]),
          ),
          irsCodeByEntity: reportIrsCodesAt({
            financialEntities,
            sortCodes,
            classificationTimeline,
            dividendTaxCategoryId: adminContext?.dividends.dividendTaxCategoryId ?? null,
          })(year),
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
            charges: defaultTaxCategory.charges.map(charge => ({
              ...charge,
              id: `${ownerId}:${year}:${charge.chargeId}`,
            })),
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
