import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { loadAnnualAuditCutoff } from '../helpers/cutoff-facts.helper.js';
import {
  ACCRUAL_ACCOUNT_ROLES,
  CUTOFF_STEP_ID,
  type AccrualAccountRole,
} from '../helpers/cutoff.helper.js';
import { buildAnnualAuditSetupChecks } from '../helpers/setup-checks.helper.js';
import { loadAnnualAuditSetupFacts } from '../helpers/setup-facts.helper.js';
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
    annualAuditCutoff: async (
      _,
      { ownerId: requestedOwnerId, year, monthsAfterYearEnd, swingRatio, swingMinimumAmount },
      { injector },
    ) => {
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        return await loadAnnualAuditCutoff(injector, {
          ownerId,
          year,
          monthsAfterYearEnd,
          swingRatio,
          swingMinimumAmount,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the annual audit cut-off for owner ${requestedOwnerId}, year ${year}`,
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
    setAnnualAuditCutoffReview: async (_, { input }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(injector, input.ownerId, 'write', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        const note = input.note?.trim() ?? '';
        if (!input.clear && !note) {
          throw new GraphQLError('A note is required to dismiss a bill or acknowledge a swing');
        }
        const at = new Date().toISOString();
        let section: 'bills' | 'swings';
        let value: Record<string, unknown> | null = null;
        if (input.kind === 'SWING') {
          if (!ACCRUAL_ACCOUNT_ROLES.includes(input.key as AccrualAccountRole)) {
            throw new GraphQLError(`Unknown accrual account "${input.key}"`);
          }
          section = 'swings';
          if (!input.clear) {
            // the acknowledgement holds the balances it was given for, read now from the ledger
            const cutoff = await loadAnnualAuditCutoff(injector, { ownerId, year: input.year });
            const account = cutoff.accounts.find(a => a.role === input.key)!;
            value = {
              note,
              closingBalance: account.closingBalance,
              priorBalance: account.priorBalance,
              at,
            };
          }
        } else {
          section = 'bills';
          if (!input.clear) {
            value = { decision: 'DISMISSED', note, at };
          }
        }
        return await injector.get(AnnualAuditProvider).setCutoffReview({
          ownerId,
          year: input.year,
          stepId: CUTOFF_STEP_ID,
          section,
          key: input.key,
          value,
        });
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the annual audit cut-off review for owner ${input.ownerId}, year ${input.year}`,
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
  AnnualAuditCutoff: {
    id: cutoff => `${cutoff.ownerId}:${cutoff.year}`,
    ownerId: cutoff => cutoff.ownerId,
    year: cutoff => cutoff.year,
    monthsAfterYearEnd: cutoff => cutoff.monthsAfterYearEnd,
    windowEnd: cutoff => cutoff.windowEnd,
    status: cutoff => cutoff.status,
    accounts: cutoff => cutoff.accounts,
    bills: cutoff => cutoff.bills,
  },
  AnnualAuditAccrualAccountBalance: {
    id: account => `${account.ownerId}:${account.year}:${account.role}`,
    account: account => account.role,
    taxCategory: async (account, _, { injector }) =>
      account.taxCategoryId
        ? ((await injector
            .get(TaxCategoriesProvider)
            .taxCategoryByIdLoader.load(account.taxCategoryId)) ?? null)
        : null,
    closingBalance: account => formatFinancialAmount(account.closingBalance, account.localCurrency),
    priorBalance: account => formatFinancialAmount(account.priorBalance, account.localCurrency),
    change: account =>
      formatFinancialAmount(
        Math.round((account.closingBalance - account.priorBalance) * 100) / 100,
        account.localCurrency,
      ),
    changeRatio: account => account.changeRatio,
    flagged: account => account.flagged,
    acknowledgement: account =>
      account.acknowledgement
        ? {
            note: account.acknowledgement.note,
            acknowledgedAt: account.acknowledgement.at
              ? new Date(account.acknowledgement.at)
              : null,
          }
        : null,
    charges: account =>
      account.charges.map(charge => ({
        ...charge,
        ownerId: account.ownerId,
        year: account.year,
        account: account.role,
        localCurrency: account.localCurrency,
      })),
  },
  AnnualAuditAccrualChargeBalance: {
    id: charge => `${charge.ownerId}:${charge.year}:${charge.account}:${charge.chargeId}`,
    chargeId: charge => charge.chargeId,
    charge: async (charge, _, { injector }) =>
      (await injector.get(ChargesProvider).getChargeByIdLoader.load(charge.chargeId)) ?? null,
    closingAmount: charge => formatFinancialAmount(charge.closingAmount, charge.localCurrency),
    priorAmount: charge => formatFinancialAmount(charge.priorAmount, charge.localCurrency),
  },
  AnnualAuditCutoffBill: {
    id: bill => `${bill.ownerId}:${bill.year}:${bill.chargeId}`,
    chargeId: bill => bill.chargeId,
    charge: async (bill, _, { injector }) =>
      (await injector.get(ChargesProvider).getChargeByIdLoader.load(bill.chargeId)) ?? null,
    documentType: bill => bill.document.type as never,
    documentDate: bill => bill.document.date!,
    direction: bill => bill.direction,
    counterparty: async (bill, _, { injector }) =>
      bill.counterpartyId
        ? ((await injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(bill.counterpartyId)) ?? null)
        : null,
    totalAmount: bill => formatFinancialAmount(bill.totalAmount, bill.document.currency_code),
    netAmount: bill => formatFinancialAmount(bill.netAmount, bill.document.currency_code),
    description: bill => bill.document.description,
    remarks: bill => bill.document.remarks,
    servicePeriodHint: bill => bill.servicePeriodHint,
    spreadYears: bill => bill.spreadYears,
    accrued: bill => bill.accrued,
    dismissal: bill =>
      bill.dismissal
        ? {
            note: bill.dismissal.note,
            dismissedAt: bill.dismissal.at ? new Date(bill.dismissal.at) : null,
          }
        : null,
  },
  AnnualAuditStepStatusInfo: {
    evidence: stepStatus => stepStatus.evidence ?? null,
  },
};
