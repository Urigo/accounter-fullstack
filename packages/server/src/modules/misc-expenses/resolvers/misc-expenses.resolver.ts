import { GraphQLError } from 'graphql';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import {
  deleteChargesIfEmpty,
  refuseAgentMoveThatEmptiesCharge,
} from '../../charges/helpers/delete-empty-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { MiscExpensesProvider } from '../providers/misc-expenses.provider.js';
import type { MiscExpensesModule } from '../types.js';
import { commonChargeFields } from './common.resolver.js';

export const miscExpensesLedgerEntriesResolvers: MiscExpensesModule.Resolvers = {
  Query: {
    miscExpensesByCharge: async (_, { chargeId }, { injector }) => {
      try {
        return await injector.get(MiscExpensesProvider).getExpensesByChargeIdLoader.load(chargeId);
      } catch (e) {
        const message = 'Error fetching misc expenses by charge';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
  },
  Mutation: {
    insertMiscExpense: async (_, { chargeId, fields }, { injector }) => {
      try {
        const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
        if (!charge) {
          throw new Error(`Charge ID="${chargeId}" not found`);
        }
        return await injector
          .get(MiscExpensesProvider)
          .insertExpense({ ...fields, chargeId, ownerId: charge.owner_id })
          .then(async res => {
            if (!res.length) {
              throw new Error('Error inserting misc expense');
            }
            await degradeChargesAccountantApproval(injector, [chargeId]);
            return res[0];
          });
      } catch (e) {
        const message = 'Error inserting misc expense';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
    insertMiscExpenses: async (_, { chargeId, expenses }, { injector }) => {
      try {
        const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
        if (!charge) {
          throw new Error(`Charge ID="${chargeId}" not found`);
        }
        await injector.get(MiscExpensesProvider).insertExpenses({
          miscExpenses: expenses.map(expense => ({
            ...expense,
            description: expense.description ?? null,
            chargeId,
            ownerId: charge.owner_id,
          })),
        });

        const degradedCharges = await degradeChargesAccountantApproval(injector, [chargeId]);

        return degradedCharges.get(chargeId) ?? charge;
      } catch (e) {
        const message = 'Error inserting misc expense';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
    updateMiscExpense: async (_, { id, fields }, context) => {
      const { injector } = context;
      // capture the expense's current charge so it too gets re-flagged when
      // the expense moves to a different charge
      const formerChargeId = await injector
        .get(MiscExpensesProvider)
        .getExpensesByIdLoader.load(id)
        .then(expense => expense?.charge_id ?? undefined)
        .catch(() => undefined);
      // Outside the try below, which answers every failure with one fixed message.
      if (fields.chargeId) {
        await refuseAgentMoveThatEmptiesCharge(
          context,
          [formerChargeId],
          { miscExpenseIds: [id] },
          [fields.chargeId],
        );
      }
      try {
        return await injector
          .get(MiscExpensesProvider)
          .updateExpense({ miscExpenseId: id, ...fields })
          .then(async res => {
            if (!res.length) {
              throw new Error('Error updating misc expense');
            }
            // the former charge may be left empty by the move - delete it to avoid a ghost charge
            if (fields.chargeId) {
              await deleteChargesIfEmpty([formerChargeId], injector, {
                keepChargeIds: [res[0].charge_id],
              });
            }
            await degradeChargesAccountantApproval(injector, [formerChargeId, res[0].charge_id]);
            return res[0];
          });
      } catch (e) {
        const message = 'Error updating misc expense';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
    deleteMiscExpense: async (_, { id }, { injector }) => {
      try {
        // capture the expense's charge before deletion so it can be re-flagged
        const chargeId = await injector
          .get(MiscExpensesProvider)
          .getExpensesByIdLoader.load(id)
          .then(expense => expense?.charge_id ?? undefined)
          .catch(() => undefined);
        return await injector
          .get(MiscExpensesProvider)
          .deleteMiscExpense({ id })
          .then(async () => {
            // the charge may be left empty by the deletion - delete it to avoid a ghost charge
            await deleteChargesIfEmpty([chargeId], injector);
            await degradeChargesAccountantApproval(injector, [chargeId]);
            return true;
          });
      } catch (e) {
        const message = 'Error deleting misc expense';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
  },
  MiscExpense: {
    id: dbExpense => dbExpense.id,
    chargeId: dbExpense => dbExpense.charge_id,
    charge: async (dbExpense, _, { injector }) => {
      try {
        return injector
          .get(ChargesProvider)
          .getChargeByIdLoader.load(dbExpense.charge_id)
          .then(charge => {
            if (!charge) {
              throw new Error(`Charge ID="${dbExpense.charge_id}" not found`);
            }
            return charge;
          });
      } catch (error) {
        const message = 'Error fetching misc expense charge';
        console.error(`${message}: ${error}`);
        throw new GraphQLError(message);
      }
    },
    creditor: async (dbExpense, _, { injector }) => {
      try {
        return injector
          .get(FinancialEntitiesProvider)
          .getFinancialEntityByIdLoader.load(dbExpense.creditor_id)
          .then(entity => {
            if (!entity) {
              throw new Error(`Financial entity ID="${dbExpense.creditor_id}" not found`);
            }
            return entity;
          });
      } catch (error) {
        const message = 'Error fetching misc expense creditor';
        console.error(`${message}: ${error}`);
        throw new GraphQLError(message);
      }
    },
    debtor: async (dbExpense, _, { injector }) => {
      try {
        return injector
          .get(FinancialEntitiesProvider)
          .getFinancialEntityByIdLoader.load(dbExpense.debtor_id)
          .then(entity => {
            if (!entity) {
              throw new Error(`Financial entity ID="${dbExpense.debtor_id}" not found`);
            }
            return entity;
          });
      } catch (error) {
        const message = 'Error fetching misc expense debtor';
        console.error(`${message}: ${error}`);
        throw new GraphQLError(message);
      }
    },
    amount: dbExpense => formatFinancialAmount(dbExpense.amount, dbExpense.currency),
    description: dbExpense => dbExpense.description,
    invoiceDate: dbExpense => dbExpense.invoice_date,
    valueDate: dbExpense => dbExpense.value_date,
  },
  BankDepositCharge: commonChargeFields,
  BusinessTripCharge: commonChargeFields,
  CreditcardBankCharge: commonChargeFields,
  CommonCharge: commonChargeFields,
  ConversionCharge: commonChargeFields,
  DividendCharge: commonChargeFields,
  FinancialCharge: commonChargeFields,
  ForeignSecuritiesCharge: commonChargeFields,
  InternalTransferCharge: commonChargeFields,
  MonthlyVatCharge: commonChargeFields,
  SalaryCharge: commonChargeFields,
};
