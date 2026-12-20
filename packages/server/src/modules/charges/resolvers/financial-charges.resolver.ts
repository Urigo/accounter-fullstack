import { GraphQLError } from 'graphql';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { getMinDate } from '../../ledger/helpers/ledger-lock.js';
import { generateLedgerRecordsForFinancialCharge } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import { getChargeType } from '../helpers/charge-type.js';
import { getChargeLedgerMeta } from '../helpers/common.helper.js';
import {
  FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  findExistingFinancialCharges,
  type ExistingFinancialCharge,
  type FinancialChargeKind,
} from '../helpers/financial-charge-lookup.helper.js';
import { generateAndTagCharge } from '../helpers/financial-charge.helper.js';
import {
  BULK_FINANCIAL_CHARGE_KINDS,
  generateFinancialChargeOfKind,
  getWriteTargetAdminContext,
  isFinancialChargeKindConfigured,
} from '../helpers/generate-financial-charge.helper.js';
import type { ChargesModule, IGetChargesByIdsResult } from '../types.js';
import { commonChargeFields } from './common.js';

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
      const existing = await findExistingFinancialCharges(
        injector,
        reportOwnerId,
        targetAdminContext,
        year,
      );

      return {
        id: `${year}-financial-charges`,
        securitiesFairValueCharge: existing.securitiesFairValue,
        securitiesFairValueChargeRequired:
          !!targetAdminContext.foreignSecurities.taxCategories
            .FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT,
        revaluationCharge: existing.revaluation,
        taxExpensesCharge: existing.taxExpenses,
        depreciationCharge: existing.depreciation ?? null,
        recoveryReserveCharge: existing.recoveryReserve ?? null,
        vacationReserveCharge: existing.vacationReserve ?? null,
        bankDepositsRevaluationCharge: existing.bankDepositsRevaluation ?? null,
      };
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
      const existing = await findExistingFinancialCharges(
        injector,
        targetId,
        adminContext,
        yearEnd,
      );
      const result: Partial<
        Record<FinancialChargeKind, ExistingFinancialCharge | IGetChargesByIdsResult>
      > = { ...existing };
      for (const kind of BULK_FINANCIAL_CHARGE_KINDS) {
        if (result[kind] || !isFinancialChargeKindConfigured(kind, targetId, adminContext)) {
          continue;
        }
        try {
          result[kind] = await generateFinancialChargeOfKind(
            kind,
            { ownerId: targetId, date: yearEnd },
            context,
            info,
          );
        } catch (e) {
          if (
            e instanceof GraphQLError &&
            e.extensions?.code === FINANCIAL_CHARGE_ALREADY_EXISTS_CODE
          ) {
            // created by a concurrent request after the lookup above: report it, create nothing
            const found = await findExistingFinancialCharges(
              injector,
              targetId,
              adminContext,
              yearEnd,
              [kind],
            );
            result[kind] = found[kind];
            continue;
          }
          throw e;
        }
      }

      return {
        id: `${yearEnd}-financial-charges`,
        securitiesFairValueCharge: result.securitiesFairValue,
        securitiesFairValueChargeRequired:
          !!adminContext.foreignSecurities.taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT,
        revaluationCharge: result.revaluation,
        taxExpensesCharge: result.taxExpenses,
        depreciationCharge: result.depreciation ?? null,
        recoveryReserveCharge: result.recoveryReserve ?? null,
        vacationReserveCharge: result.vacationReserve ?? null,
        bankDepositsRevaluationCharge: result.bankDepositsRevaluation ?? null,
      };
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
  FinancialCharge: {
    __isTypeOf: async (DbCharge, { injector }) =>
      (await getChargeType(DbCharge, injector).catch(error => {
        throw errorSimplifier('Failed to determine charge type', error);
      })) === ChargeTypeEnum.Financial,
    ...commonChargeFields,
    type: () => 'FINANCIAL',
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
