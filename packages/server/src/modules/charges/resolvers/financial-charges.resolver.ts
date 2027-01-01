import { GraphQLError } from 'graphql';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { getMinDate } from '../../ledger/helpers/ledger-lock.js';
import { isYearEndEstimate } from '../../ledger/helpers/year-end-estimate.helper.js';
import { YEAR_END_INPUTS_MISSING_CODE } from '../../ledger/helpers/year-end-inputs.helper.js';
import { generateLedgerRecordsForFinancialCharge } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import { getChargeType } from '../helpers/charge-type.js';
import { getChargeLedgerMeta } from '../helpers/common.helper.js';
import {
  FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  FINANCIAL_CHARGE_KIND_VALUES,
  FINANCIAL_CHARGE_KINDS,
  financialChargeKindOfValue,
  findYearEndFinancialCharges,
  type ExistingFinancialCharge,
  type FinancialChargeKind,
} from '../helpers/financial-charge-lookup.helper.js';
import { generateAndTagCharge } from '../helpers/financial-charge.helper.js';
import {
  assignYearEndFinancialCharge,
  BULK_FINANCIAL_CHARGE_KINDS,
  generateFinancialChargeOfKind,
  getWriteTargetAdminContext,
  isFinancialChargeKindConfigured,
} from '../helpers/generate-financial-charge.helper.js';
import { assessSecuritiesFairValueCharge } from '../helpers/securities-fair-value-charge-status.helper.js';
import {
  isYearEndFinancialChargeSlotLocked,
  yearEndFinancialChargeSlotAssessment,
  yearEndFinancialChargeSlotInputs,
  yearEndFinancialChargeSlotOfCharge,
  yearEndFinancialChargeSlots,
} from '../helpers/year-end-charge-slot.helper.js';
import type {
  ChargesModule,
  FinancialChargesGenerationResultProto,
  IGetChargesByIdsResult,
} from '../types.js';
import { commonChargeFields } from './common.js';

/**
 * The FinancialChargesGenerationResult of a period: each slot's registered charge, and the charges
 * that look like a slot's charge but fill none (candidates of an empty slot, duplicates of a
 * registered one).
 */
function financialChargesResult(
  id: string,
  {
    ownerId,
    adminContext,
    date,
  }: {
    /** The business the charges are of, with its own admin context */
    ownerId: string;
    adminContext: AdminContext;
    /** The date the charges were looked up for */
    date: TimelessDateString;
  },
  {
    registered,
    unassigned,
  }: {
    registered: Partial<
      Record<FinancialChargeKind, ExistingFinancialCharge | IGetChargesByIdsResult>
    >;
    unassigned: Partial<Record<FinancialChargeKind, ExistingFinancialCharge[]>>;
  },
): FinancialChargesGenerationResultProto {
  return {
    id,
    ownerId,
    adminContext,
    year: Number(date.substring(0, 4)),
    date,
    securitiesFairValueCharge: registered.securitiesFairValue ?? null,
    securitiesFairValueChargeRequired:
      !!adminContext.foreignSecurities.taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT,
    revaluationCharge: registered.revaluation ?? null,
    taxExpensesCharge: registered.taxExpenses ?? null,
    depreciationCharge: registered.depreciation ?? null,
    recoveryReserveCharge: registered.recoveryReserve ?? null,
    vacationReserveCharge: registered.vacationReserve ?? null,
    bankDepositsRevaluationCharge: registered.bankDepositsRevaluation ?? null,
    unassignedCharges: FINANCIAL_CHARGE_KINDS.flatMap(kind => {
      const charges = unassigned[kind];
      return charges?.length
        ? [{ id: `${id}-${kind}`, kind: FINANCIAL_CHARGE_KIND_VALUES[kind], charges }]
        : [];
    }),
  };
}

export const financialChargesResolvers: ChargesModule.Resolvers = {
  Query: {
    annualFinancialCharges: async (_, { ownerId, year }, { injector }) => {
      // This report is shaped around a single business's tax categories. When a
      // business is requested explicitly, validate it is within the read scope
      // and use its admin context; otherwise default to the request's primary.
      let targetAdminContext;
      let reportOwnerId: string;
      if (ownerId) {
        const [scopedId] = await injector.get(ScopeProvider).getReadScope([ownerId]);
        targetAdminContext = await injector
          .get(AdminContextProvider)
          .adminContextByOwnerIdLoader.load(scopedId);
        if (!targetAdminContext) {
          throw new GraphQLError('Admin context not found for the requested business', {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        reportOwnerId = scopedId!;
      } else {
        targetAdminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
        // the request's primary business, whose admin context this is
        reportOwnerId = targetAdminContext.ownerId;
      }

      // the same lookup the generate mutations refuse a duplicate by
      const existing = await findYearEndFinancialCharges(
        injector,
        reportOwnerId,
        targetAdminContext,
        year,
      );

      return financialChargesResult(
        `${year}-financial-charges`,
        { ownerId: reportOwnerId, adminContext: targetAdminContext, date: year },
        existing,
      );
    },
  },
  Mutation: {
    generateRevaluationCharge: (_, { date, ownerId }, context, info) =>
      generateFinancialChargeOfKind('revaluation', { ownerId, date }, context, info),
    generateBankDepositsRevaluationCharge: (_, { date, ownerId }, context, info) =>
      generateFinancialChargeOfKind('bankDepositsRevaluation', { ownerId, date }, context, info),
    generateTaxExpensesCharge: (_, { year, ownerId }, context, info) =>
      generateFinancialChargeOfKind('taxExpenses', { ownerId, date: year }, context, info),
    generateDepreciationCharge: (_, { year, ownerId }, context, info) =>
      generateFinancialChargeOfKind('depreciation', { ownerId, date: year }, context, info),
    generateRecoveryReserveCharge: (_, { year, ownerId }, context, info) =>
      generateFinancialChargeOfKind('recoveryReserve', { ownerId, date: year }, context, info),
    generateVacationReserveCharge: (_, { year, ownerId }, context, info) =>
      generateFinancialChargeOfKind('vacationReserve', { ownerId, date: year }, context, info),
    generateSecuritiesFairValueCharge: (_, { year, ownerId }, context, info) =>
      generateFinancialChargeOfKind('securitiesFairValue', { ownerId, date: year }, context, info),
    generateFinancialCharges: async (_, { date, ownerId }, context, info) => {
      const { injector } = context;
      const { ownerId: targetId, adminContext } = await getWriteTargetAdminContext(
        injector,
        ownerId,
      );
      const yearEnd = `${date.substring(0, 4)}-12-31` as TimelessDateString;

      // Only the missing ones: each generation also checks again under its own lock, so a charge
      // created meanwhile is skipped rather than duplicated.
      const existing = await findYearEndFinancialCharges(injector, targetId, adminContext, yearEnd);
      const registered: Partial<
        Record<FinancialChargeKind, ExistingFinancialCharge | IGetChargesByIdsResult>
      > = { ...existing.registered };
      const unassigned = { ...existing.unassigned };
      let inputsMissing = false;
      for (const kind of BULK_FINANCIAL_CHARGE_KINDS) {
        if (
          // the tax is computed from the profit after the charges that could not be generated
          (kind === 'taxExpenses' && inputsMissing) ||
          registered[kind] ||
          unassigned[kind]?.length ||
          !isFinancialChargeKindConfigured(kind, targetId, adminContext)
        ) {
          continue;
        }
        try {
          registered[kind] = await generateFinancialChargeOfKind(
            kind,
            { ownerId: targetId, date: yearEnd },
            context,
            info,
          );
        } catch (e) {
          if (e instanceof GraphQLError && e.extensions?.code === YEAR_END_INPUTS_MISSING_CODE) {
            // its slot's `inputs` say what is missing
            inputsMissing = true;
            continue;
          }
          if (
            e instanceof GraphQLError &&
            e.extensions?.code === FINANCIAL_CHARGE_ALREADY_EXISTS_CODE
          ) {
            // created by a concurrent request after the lookup above: report it, create nothing
            const found = await findYearEndFinancialCharges(
              injector,
              targetId,
              adminContext,
              yearEnd,
              [kind],
            );
            registered[kind] = found.registered[kind];
            unassigned[kind] = found.unassigned[kind];
            continue;
          }
          throw e;
        }
      }

      return financialChargesResult(
        `${yearEnd}-financial-charges`,
        { ownerId: targetId, adminContext, date: yearEnd },
        {
          registered,
          unassigned,
        },
      );
    },
    assignYearEndFinancialCharge: async (_, { chargeId, kind, date }, { injector }) => {
      const financialKind = financialChargeKindOfValue(kind);
      if (!financialKind) {
        throw new GraphQLError(`Unknown year-end financial charge kind "${kind}"`);
      }
      return assignYearEndFinancialCharge(injector, { chargeId, kind: financialKind, date });
    },
    generateBalanceCharge: async (_, { description, balanceRecords }, context, info) => {
      const { injector } = context;

      if (!balanceRecords.length) {
        throw new GraphQLError('Balance charge must include balance records');
      }
      const { defaultTaxCategoryId, ownerId, ledgerLock } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();

      if (!defaultTaxCategoryId) {
        throw new GraphQLError('Default tax category missing');
      }

      try {
        if (ledgerLock) {
          const minDate = getMinDate(
            balanceRecords.flatMap(record => [
              record.invoiceDate,
              instantToTimelessDate(record.valueDate),
            ]),
          );
          if (minDate && minDate <= ledgerLock) {
            throw new GraphQLError('Cannot generate balance charge for locked period');
          }
        }

        const charge = await generateAndTagCharge(
          injector,
          ownerId,
          defaultTaxCategoryId,
          description,
        );

        await Promise.all(
          balanceRecords.map(async record => {
            if (!record.debtorId && !record.creditorId) {
              throw new GraphQLError(
                'Balance record must include at least one counterparty (debtor or creditor)',
              );
            }
            await injector
              .get(MiscExpensesProvider)
              .insertExpense({ ...record, chargeId: charge.id })
              .catch(() => {
                throw new GraphQLError('Error adding balance records');
              });
          }),
        );

        await generateLedgerRecordsForFinancialCharge(
          charge,
          { insertLedgerRecordsIfNotExists: true },
          context,
          info,
        );

        return charge;
      } catch (e) {
        throw errorSimplifier('Error generating balance charge', e);
      }
    },
  },
  FinancialChargesGenerationResult: {
    securitiesFairValueChargeStatus: async (
      { securitiesFairValueCharge, adminContext, year },
      _,
      { injector },
    ) => {
      if (!securitiesFairValueCharge) {
        return null;
      }
      try {
        return await assessSecuritiesFairValueCharge(
          injector,
          securitiesFairValueCharge,
          adminContext,
          year,
        );
      } catch (error) {
        throw errorSimplifier('Failed to check the securities fair value charge', error);
      }
    },
    slots: ({ ownerId, adminContext, date, ...charges }, { kinds }) =>
      yearEndFinancialChargeSlots(
        ownerId,
        adminContext,
        date,
        {
          revaluation: charges.revaluationCharge ?? undefined,
          bankDepositsRevaluation: charges.bankDepositsRevaluationCharge ?? undefined,
          taxExpenses: charges.taxExpensesCharge ?? undefined,
          depreciation: charges.depreciationCharge ?? undefined,
          recoveryReserve: charges.recoveryReserveCharge ?? undefined,
          vacationReserve: charges.vacationReserveCharge ?? undefined,
          securitiesFairValue: charges.securitiesFairValueCharge ?? undefined,
        },
        kinds
          ? kinds.flatMap(value => financialChargeKindOfValue(value) ?? [])
          : FINANCIAL_CHARGE_KINDS,
      ),
  },
  YearEndFinancialChargeSlot: {
    id: ({ ownerId, kind, period }) => `${ownerId}-${period}-${kind}-slot`,
    kind: ({ kind }) => FINANCIAL_CHARGE_KIND_VALUES[kind],
    period: ({ period }) => period,
    charge: ({ charge }) => charge,
    required: ({ required }) => required,
    locked: (slot, _, { injector }) => isYearEndFinancialChargeSlotLocked(slot, injector),
    estimate: ({ period }) => isYearEndEstimate(period),
    status: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).status,
    failureReasons: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).failureReasons,
    generatedWithErrors: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).generatedWithErrors,
    differsByRoundingOnly: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).roundingOnly,
    surplusRecordsCount: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).surplusRecordsCount,
    missingRecordsCount: async (slot, _, context, info) =>
      (await yearEndFinancialChargeSlotAssessment(slot, context, info)).missingRecordsCount,
    inputs: async (slot, _, context, info) => {
      try {
        const inputs = await yearEndFinancialChargeSlotInputs(slot, context, info);
        // ids are unique across the slots of an answer, for the clients' caches
        const slotId = `${slot.ownerId}-${slot.period}-${slot.kind}`;
        return inputs.map(input => ({ ...input, id: `${slotId}-${input.id}` }));
      } catch (error) {
        throw errorSimplifier('Failed to check what the year-end charge is computed from', error);
      }
    },
  },
  YearEndFinancialChargeInput: {
    id: ({ id }) => id,
    kind: ({ kind }) => kind,
    required: ({ required }) => required,
    subject: ({ subject }) => subject,
    subjectId: ({ subjectId }) => subjectId,
    state: ({ issue, estimated }) => (estimated ? 'ESTIMATED' : issue ? 'MISSING' : 'PRESENT'),
    issue: ({ issue }) => issue,
  },
  SecuritiesFairValueChargeStatus: {
    id: ({ chargeId }) => `${chargeId}-securities-fair-value-status`,
    chargeId: ({ chargeId }) => chargeId,
    upToDate: ({ upToDate }) => upToDate,
    estimate: ({ estimate }) => estimate,
    final: ({ final }) => final,
    addedSecurities: ({ addedSecurities }) => addedSecurities,
    removedSecurities: ({ removedSecurities }) => removedSecurities,
    changedSecurities: ({ changedSecurities }) => changedSecurities,
    otherChanges: ({ otherChanges }) => otherChanges,
    missingPrices: ({ missingPrices }) => missingPrices,
    issues: ({ issues }) => issues,
    locked: ({ locked }) => locked,
  },
  SecuritiesFairValueMissingPrice: {
    id: ({ securityBusinessId }) => securityBusinessId,
    name: ({ name }) => name,
    reason: ({ reason }) => reason,
  },
  FinancialCharge: {
    __isTypeOf: async (DbCharge, { injector }) =>
      (await getChargeType(DbCharge, injector).catch(error => {
        throw errorSimplifier('Failed to determine charge type', error);
      })) === ChargeTypeEnum.Financial,
    ...commonChargeFields,
    type: () => 'FINANCIAL',
    yearEndSlot: (DbCharge, _, { injector }) =>
      yearEndFinancialChargeSlotOfCharge(injector, DbCharge),
    vat: () => null,
    totalAmount: () => null,
    property: () => false,
    isInvoicePaymentDifferentCurrency: () => false,
    minEventDate: async (DbCharge, _, { injector }) => {
      try {
        const { ledgerMinInvoiceDate } = await getChargeLedgerMeta(DbCharge.id, injector);
        return ledgerMinInvoiceDate;
      } catch (error) {
        throw errorSimplifier('Failed to fetch min event date', error);
      }
    },
    minDebitDate: async (DbCharge, _, { injector }) => {
      try {
        const { ledgerMinValueDate } = await getChargeLedgerMeta(DbCharge.id, injector);
        return ledgerMinValueDate;
      } catch (error) {
        throw errorSimplifier('Failed to fetch min debit date', error);
      }
    },
    maxEventDate: async (DbCharge, _, { injector }) => {
      try {
        const { ledgerMaxInvoiceDate } = await getChargeLedgerMeta(DbCharge.id, injector);
        return ledgerMaxInvoiceDate;
      } catch (error) {
        throw errorSimplifier('Failed to fetch max event date', error);
      }
    },
    maxDebitDate: async (DbCharge, _, { injector }) => {
      try {
        const { ledgerMaxValueDate } = await getChargeLedgerMeta(DbCharge.id, injector);
        return ledgerMaxValueDate;
      } catch (error) {
        throw errorSimplifier('Failed to fetch max debit date', error);
      }
    },
    // minDocumentsDate:
    // validationData:
    // metadata:
    yearsOfRelevance: () => null,
  },
};
