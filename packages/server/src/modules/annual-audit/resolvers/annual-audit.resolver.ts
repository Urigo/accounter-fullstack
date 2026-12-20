import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { loadOwnerLedger } from '../../reports/helpers/annual-tax-data.helper.js';
import { netAmountsByFinancialEntity } from '../../reports/helpers/shaam6111-computation.helper.js';
import { reportIrsCodesAt } from '../../reports/helpers/shaam6111.helper.js';
import { buildAnnualAuditSetupChecks } from '../helpers/setup-checks.helper.js';
import { loadAnnualAuditSetupFacts } from '../helpers/setup-facts.helper.js';
import { buildSortCodeChecks } from '../helpers/sort-code-checks.helper.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';
import { OpeningBalanceCheckProvider } from '../providers/opening-balance-check.provider.js';
import type { AnnualAuditModule, SetAnnualAuditStepStatusInput } from '../types.js';
import {
  resolveTaxPayableOwner,
  taxPayableRollForwardResponse,
} from './tax-payable-roll-forward.resolver.js';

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

/** An amount of the opening balance check, in the local currency of the business it checks. */
async function localAmount(injector: Injector, ownerId: string, amount: number) {
  const context = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId);
  const currency =
    context?.defaultLocalCurrency ??
    (await injector.get(AdminContextProvider).getVerifiedAdminContext()).defaultLocalCurrency;
  return formatFinancialAmount(amount, currency);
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
    annualAuditOpeningBalanceCheck: async (
      _,
      { ownerId: requestedOwnerId, year },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        return await injector.get(OpeningBalanceCheckProvider).getCheck(ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to check the opening balances for owner ${requestedOwnerId}, year ${year}`,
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
    annualAuditTaxPayableRollForward: async (
      _,
      { ownerId: requestedOwnerId, year },
      { injector },
    ) => {
      try {
        const ownerId = await resolveTaxPayableOwner(injector, requestedOwnerId, 'read');
        return await taxPayableRollForwardResponse(injector, ownerId, year);
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the tax payable roll-forward for owner ${requestedOwnerId}, year ${year}`,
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
        const ownerId = await resolveReportOwner(injector, input.ownerId, 'write', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        return await injector.get(OpeningBalanceCheckProvider).setExplanation({
          ownerId,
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
    setAnnualAuditTaxPayableNote: async (_, { input }, { injector }) => {
      try {
        const ownerId = await resolveTaxPayableOwner(injector, input.ownerId, 'write');
        return await injector.get(AnnualAuditProvider).setTaxPayableNote({
          ownerId,
          year: input.year,
          chargeId: input.chargeId,
          note: input.note,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the tax payable note for owner ${input.ownerId}, year ${input.year}`,
          error,
        );
      }
    },
    setAnnualAuditTaxPayableAdvancePeriod: async (_, { input }, { injector }) => {
      try {
        const ownerId = await resolveTaxPayableOwner(injector, input.ownerId, 'write');
        return await injector.get(AnnualAuditProvider).setTaxPayableAdvancePeriod({
          ownerId,
          paymentYear: input.paymentYear,
          chargeId: input.chargeId,
          period: input.period,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the advance period for owner ${input.ownerId}, charge ${input.chargeId}`,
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
    signedOff: (difference, _, { injector }) =>
      localAmount(injector, difference.ownerId, difference.signedOff),
    books: (difference, _, { injector }) =>
      localAmount(injector, difference.ownerId, difference.books),
    difference: (difference, _, { injector }) =>
      localAmount(injector, difference.ownerId, difference.difference),
    explanation: difference => difference.explanation?.text ?? null,
    explainedDifference: (difference, _, { injector }) =>
      difference.explanation
        ? localAmount(injector, difference.ownerId, difference.explanation.difference)
        : null,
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
