import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import type { IGetFinancialAccountsByOwnerIdsResult } from '../../financial-accounts/types.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  missingFinancialAccountNonTradableTaxCategoryMessage,
  missingFinancialAccountTaxCategoryMessage,
} from './utils.helper.js';

export type MissingFinancialAccountTaxCategory = {
  account: IGetFinancialAccountsByOwnerIdsResult;
  currency: Currency;
  /** The business whose accounts list edits the account */
  ownerId: string;
  /** Whether it is the non-tradable (לא סחיר) tax category of a securities account that is missing */
  nonTradable: boolean;
};

/**
 * The financial accounts, with the currency each lacks a tax category for, behind the errors a
 * ledger generation reported for this charge.
 *
 * The generators catch the error `getFinancialAccountTaxCategoryId` throws and keep only its text,
 * so the accounts are recognized by that text: each account the charge could have booked (the
 * owner's and those of its transactions) is matched in every currency. Nothing is reported that
 * the ledger did not report itself.
 */
export async function getMissingFinancialAccountTaxCategories(
  injector: Injector,
  charge: Pick<IGetChargesByIdsResult, 'id' | 'owner_id'>,
  errors: readonly string[],
): Promise<MissingFinancialAccountTaxCategory[]> {
  if (errors.length === 0) {
    return [];
  }

  const financialAccountsProvider = injector.get(FinancialAccountsProvider);
  const [ownerAccounts, transactions] = await Promise.all([
    financialAccountsProvider.getFinancialAccountsByOwnerIdLoader.load(charge.owner_id),
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(charge.id),
  ]);

  const accounts = new Map(ownerAccounts.map(account => [account.id, account]));
  const otherAccountIds = new Set(
    transactions.map(transaction => transaction.account_id).filter(id => !accounts.has(id)),
  );
  const otherAccounts = await Promise.all(
    Array.from(otherAccountIds).map(id =>
      financialAccountsProvider.getFinancialAccountByAccountIDLoader.load(id),
    ),
  );
  for (const account of otherAccounts) {
    if (account) {
      accounts.set(account.id, account);
    }
  }

  const reported = new Set(errors);
  const missing: MissingFinancialAccountTaxCategory[] = [];
  for (const account of accounts.values()) {
    for (const currency of Object.values(Currency)) {
      const ownerId = account.owner ?? charge.owner_id;
      if (reported.has(missingFinancialAccountTaxCategoryMessage(account, currency))) {
        missing.push({ account, currency, ownerId, nonTradable: false });
      }
      if (reported.has(missingFinancialAccountNonTradableTaxCategoryMessage(account, currency))) {
        missing.push({ account, currency, ownerId, nonTradable: true });
      }
    }
  }
  return missing;
}
