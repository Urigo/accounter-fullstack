import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';

/** A charge about to be given a type, with the charges whose records it will hold by then. */
export type ChargeRetype = {
  chargeId: string;
  type?: string | null;
  /** Charges being merged into it: their transactions become its own */
  mergedChargeIds?: readonly string[];
};

/**
 * Refuses to make FINANCIAL a charge that holds bank transactions.
 *
 * A FINANCIAL charge is an accounting-only entry (revaluation, depreciation, reserves, a balance),
 * created by the generate mutations, and its ledger comes from its tax category alone. Given to a
 * charge of bank transactions, the type hides what the charge is missing (a FINANCIAL charge needs
 * no counterparty or documents) and leaves it with no ledger: the financial generator has nothing
 * for its tax category. Documents are no sign of this: a balance or revaluation charge can carry
 * its working papers.
 *
 * A charge that is already FINANCIAL passes, so the rest of its fields can still be edited by a
 * form that sends the type along.
 */
export async function refuseFinancialTypeForChargesWithTransactions(
  injector: Injector,
  retypes: readonly ChargeRetype[],
): Promise<void> {
  const toFinancial = retypes.filter(retype => retype.type === 'FINANCIAL');
  if (toFinancial.length === 0) {
    return;
  }

  const charges = await injector
    .get(ChargesProvider)
    .getChargeByIdLoader.loadMany(toFinancial.map(retype => retype.chargeId));
  const changing = toFinancial.filter((_retype, index) => {
    const charge = charges[index];
    return !charge || charge instanceof Error || charge.type !== 'FINANCIAL';
  });

  const transactionsLoader = injector.get(TransactionsProvider).transactionsByChargeIDLoader;
  const refused: string[] = [];
  for (const retype of changing) {
    const transactions = await transactionsLoader.loadMany([
      retype.chargeId,
      ...(retype.mergedChargeIds ?? []),
    ]);
    if (transactions.some(list => !(list instanceof Error) && list.length > 0)) {
      refused.push(retype.chargeId);
    }
  }

  if (refused.length > 0) {
    const ids = refused.join('", "');
    throw new GraphQLError(
      refused.length === 1
        ? `Type FINANCIAL is for accounting-only charges with no bank transactions, created by the generate mutations (revaluation, depreciation, reserves, balance). Charge "${ids}" holds bank transactions: leave the type unset or set COMMON. A charge of bank fees alone is booked as COMMON on the general fees tax category.`
        : `Type FINANCIAL is for accounting-only charges with no bank transactions, created by the generate mutations (revaluation, depreciation, reserves, balance). Charges "${ids}" hold bank transactions: leave the type unset or set COMMON. A charge of bank fees alone is booked as COMMON on the general fees tax category.`,
    );
  }
}
