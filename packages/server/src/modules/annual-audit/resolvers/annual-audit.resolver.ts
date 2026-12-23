import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { buildAnnualAuditSetupChecks } from '../helpers/setup-checks.helper.js';
import { loadAnnualAuditSetupFacts } from '../helpers/setup-facts.helper.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';
import { OpeningBalanceCheckProvider } from '../providers/opening-balance-check.provider.js';
import type { AnnualAuditModule, SetAnnualAuditStepStatusInput } from '../types.js';

/**
 * The roles that may read the annual audit setup checks. The typeDefs' `@requiresAnyRole`
 * directive repeats this list as a literal and must be kept in sync with it.
 */
const ANNUAL_AUDIT_ROLES = ['business_owner', 'accountant'] as const;

/**
 * Saves a step's manual status. Step 3 cannot be COMPLETED while the opening balance check lists a
 * difference without an explanation: approving the step means there is none, or each is explained.
 */
async function upsertStepStatus(injector: Injector, input: SetAnnualAuditStepStatusInput) {
  if (input.stepId === '3' && input.status === 'COMPLETED') {
    await injector.get(OpeningBalanceCheckProvider).assertApprovable(input.ownerId, input.year);
  }
  return injector.get(AnnualAuditProvider).upsertStepStatus(input);
}

async function localAmount(injector: Injector, amount: number) {
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  return formatFinancialAmount(amount, defaultLocalCurrency);
}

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
    annualAuditOpeningBalanceCheck: async (_, { ownerId, year }, { injector }) => {
      try {
        return await injector.get(OpeningBalanceCheckProvider).getCheck(ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to check the opening balances for owner ${ownerId}, year ${year}`,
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
        return await upsertStepStatus(injector, {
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
    setAnnualAuditOpeningBalanceExplanation: async (_, { input }, { injector }) => {
      try {
        return await injector.get(OpeningBalanceCheckProvider).setExplanation({
          ownerId: input.ownerId,
          year: input.year,
          entityId: input.entityId,
          explanation: input.explanation,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the opening balance explanation of account ${input.entityId} for owner ${input.ownerId}, year ${input.year}`,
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
        return await upsertStepStatus(injector, {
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
  AnnualAuditOpeningBalanceCheck: {
    id: check => `${check.ownerId}:${check.year}`,
    ownerId: check => check.ownerId,
    year: check => check.year,
    closingDate: check => check.closingDate,
    source: check => check.source,
    templateName: check => check.templateName,
    capturedAt: check => check.capturedAt,
    comparedCount: check => check.comparedCount,
    differences: check =>
      check.differences.map(difference => ({
        ...difference,
        ownerId: check.ownerId,
        year: check.year,
      })),
    unexplainedCount: check => check.unexplainedCount,
  },
  AnnualAuditOpeningBalanceDifference: {
    id: difference => `${difference.ownerId}:${difference.year}:${difference.entityId}`,
    entityId: difference => difference.entityId,
    entity: (difference, _, { injector }) =>
      injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(difference.entityId)
        .then(entity => entity ?? null),
    signedOff: (difference, _, { injector }) => localAmount(injector, difference.signedOff),
    books: (difference, _, { injector }) => localAmount(injector, difference.books),
    difference: (difference, _, { injector }) => localAmount(injector, difference.difference),
    explanation: difference => difference.explanation?.text ?? null,
    explainedDifference: (difference, _, { injector }) =>
      difference.explanation ? localAmount(injector, difference.explanation.difference) : null,
    isExplained: difference => difference.isExplained,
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
