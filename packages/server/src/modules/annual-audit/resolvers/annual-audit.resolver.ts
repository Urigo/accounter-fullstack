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
  MINOR_BILLS_KEY,
  periodCalculation,
  shareCalculation,
  validateCutoffSettings,
  type AccrualAccountRole,
} from '../helpers/cutoff.helper.js';
import { daysBetween, daysInYear } from '../helpers/service-period.helper.js';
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
    annualAuditCutoff: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        return await loadAnnualAuditCutoff(injector, { ownerId, year });
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the annual audit cut-off for owner ${requestedOwnerId}, year ${year}`,
          error,
        );
      }
    },
    annualAuditCutoffSettings: async (_, { ownerId: requestedOwnerId }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        const settings = await injector.get(AnnualAuditProvider).getCutoffSettings(ownerId);
        return { ...settings, ownerId };
      } catch (error) {
        throw errorSimplifier(
          `Failed to get the annual audit cut-off settings for owner ${requestedOwnerId}`,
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
    setAnnualAuditCutoffSettings: async (_, { input }, { injector }) => {
      try {
        const ownerId = await resolveReportOwner(injector, input.ownerId, 'write', {
          allowedRoles: ANNUAL_AUDIT_ROLES,
          subject: 'annual audit',
        });
        const patch = validateCutoffSettings(input);
        const settings = await injector.get(AnnualAuditProvider).setCutoffSettings(ownerId, patch);
        return { ...settings, ownerId };
      } catch (error) {
        throw errorSimplifier(
          `Failed to save the annual audit cut-off settings for owner ${input.ownerId}`,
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
        let section: 'bills' | 'swings' | 'minorBills';
        let key: string;
        let value: Record<string, unknown> | null = null;
        if (input.kind === 'MINOR_BILLS') {
          section = 'minorBills';
          key = MINOR_BILLS_KEY;
          if (!input.clear) {
            // the note covers the minor bills listed now; one that becomes material needs its own
            const cutoff = await loadAnnualAuditCutoff(injector, { ownerId, year: input.year });
            const chargeIds = cutoff.bills
              .filter(
                bill => !bill.blocking && !bill.accrued && bill.billClass !== 'AFTER_YEAR_END',
              )
              .map(bill => bill.chargeId);
            if (!chargeIds.length) {
              throw new GraphQLError('There are no minor bills to dismiss');
            }
            value = { note, chargeIds, at };
          }
        } else if (input.kind === 'SWING') {
          if (!ACCRUAL_ACCOUNT_ROLES.includes(input.key as AccrualAccountRole)) {
            throw new GraphQLError(`Unknown accrual account "${input.key}"`);
          }
          section = 'swings';
          key = input.key!;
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
          if (!input.key) {
            throw new GraphQLError('A bill is named by its charge ID');
          }
          section = 'bills';
          key = input.key;
          if (!input.clear) {
            value = { decision: 'DISMISSED', note, at };
          }
        }
        return await injector.get(AnnualAuditProvider).setCutoffReview({
          ownerId,
          year: input.year,
          stepId: CUTOFF_STEP_ID,
          section,
          key,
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
    settings: cutoff => cutoff.settings,
    windowEnd: cutoff => cutoff.windowEnd,
    ledgerLock: cutoff => cutoff.ledgerLock,
    closingYearLocked: cutoff => cutoff.closingYearLocked,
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
    documents: bill => bill.documents.map(doc => ({ ...doc, year: bill.year })),
    billClass: bill => bill.billClass,
    spreadYears: bill => bill.spreadYears,
    accrued: bill => bill.accrued,
    proposal: bill =>
      bill.proposal
        ? {
            closingYearShare:
              bill.proposal.closingYearShare === null
                ? null
                : formatFinancialAmount(
                    bill.proposal.closingYearShare,
                    bill.document.currency_code,
                  ),
            localShare:
              bill.proposal.localShare === null
                ? null
                : formatFinancialAmount(bill.proposal.localShare, bill.localCurrency),
            wholeCharge: bill.proposal.wholeCharge,
            needsAmount: bill.proposal.needsAmount,
            choices: bill.proposal.choices.map(choice => ({
              ...choice,
              year: bill.year,
              netAmount: bill.documents[0]?.netAmount ?? bill.netAmount,
              currency: bill.document.currency_code,
            })),
            refusal: bill.proposal.refusal,
          }
        : null,
    belowMateriality: bill => bill.belowMateriality,
    blocking: bill => bill.blocking,
    dismissal: bill =>
      bill.dismissal
        ? {
            note: bill.dismissal.note,
            dismissedAt: bill.dismissal.at ? new Date(bill.dismissal.at) : null,
            bulk: bill.dismissal.bulk,
          }
        : null,
  },
  AnnualAuditCutoffBillDocument: {
    documentId: doc => doc.document.id,
    documentType: doc => doc.document.type as never,
    documentDate: doc => doc.document.date!,
    netAmount: doc => formatFinancialAmount(doc.netAmount, doc.document.currency_code),
    description: doc => doc.document.description,
    remarks: doc => doc.document.remarks,
    servicePeriodHint: doc => {
      const texts = [
        ...doc.periods.map(p => p.text),
        ...doc.ambiguous.map(a => a.text),
        ...doc.unreadable,
      ];
      return texts.length ? [...new Set(texts)].join('; ') : null;
    },
    periodState: doc => doc.periodState,
    periods: doc => doc.periods.map(period => ({ ...period, year: doc.year })),
    ambiguousPeriods: doc => doc.ambiguous.map(period => ({ ...period, year: doc.year })),
    unreadablePeriods: doc => doc.unreadable,
    closingYearShare: doc =>
      doc.closingYearShare === null
        ? null
        : formatFinancialAmount(doc.closingYearShare, doc.document.currency_code),
    calculation: doc => shareCalculation(doc),
  },
  AnnualAuditStatedPeriod: {
    start: period => period.start,
    end: period => period.end,
    text: period => period.text,
    label: period => period.label,
    order: period => period.order,
    periodDays: period => daysBetween(period.start, period.end),
    closingYearDays: period => daysInYear(period, period.year),
  },
  AnnualAuditAmbiguousPeriod: {
    text: period => period.text,
    readings: period => period.readings.map(reading => ({ ...reading, year: period.year })),
  },
  AnnualAuditCutoffShareChoice: {
    period: choice => ({ ...choice.period, year: choice.year }),
    closingYearShare: choice => formatFinancialAmount(choice.closingYearShare, choice.currency),
    calculation: choice =>
      periodCalculation(
        choice.period,
        choice.closingYearDays,
        choice.periodDays,
        choice.netAmount,
        choice.closingYearShare,
        choice.currency,
      ),
  },
  AnnualAuditCutoffSettings: {
    id: settings => settings.ownerId,
    swingRatio: settings => settings.swingRatio,
    swingMinimumAmount: settings => settings.swingMinimumAmount,
    monthsAfterYearEnd: settings => settings.monthsAfterYearEnd,
    materialityAmount: settings => settings.materialityAmount,
  },
  AnnualAuditStepStatusInfo: {
    evidence: stepStatus => stepStatus.evidence ?? null,
  },
};
