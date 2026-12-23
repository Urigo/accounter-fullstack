import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteBankAccountParams,
  IDeleteBankAccountQuery,
  IGetAllFinancialBankAccountsQuery,
  IGetAllFinancialBankAccountsResult,
  IGetFinancialBankAccountsByIdsQuery,
  IGetOwnedBankAccountsByIdsQuery,
  IGetOwnedBankAccountsQuery,
  IGetOwnedBankAccountsResult,
  IInsertBankAccountsParams,
  IInsertBankAccountsQuery,
  IUpdateBankAccountParams,
  IUpdateBankAccountQuery,
} from '../types.js';

const getFinancialBankAccountsByIds = sql<IGetFinancialBankAccountsByIdsQuery>`
  SELECT id,
    bank_number,
    branch_number,
    iban,
    swift_code,
    extended_bank_number,
    party_preferred_indication,
    party_account_involvement_code,
    account_deal_date,
    account_update_date,
    meteg_doar_net,
    kod_harshaat_peilut,
    account_closing_reason_code,
    account_agreement_opening_date,
    service_authorization_desc,
    branch_type_code,
    mymail_entitlement_switch,
    product_label
  FROM accounter_schema.financial_bank_accounts
  WHERE id IN $$bankAccountIds;`;

const getAllFinancialBankAccounts = sql<IGetAllFinancialBankAccountsQuery>`
  SELECT id,
    bank_number,
    branch_number,
    iban,
    swift_code,
    extended_bank_number,
    party_preferred_indication,
    party_account_involvement_code,
    account_deal_date,
    account_update_date,
    meteg_doar_net,
    kod_harshaat_peilut,
    account_closing_reason_code,
    account_agreement_opening_date,
    service_authorization_desc,
    branch_type_code,
    mymail_entitlement_switch,
    product_label
  FROM accounter_schema.financial_bank_accounts;`;

/**
 * A bank account with its owner, its number and its bank and branch: what tells one account from
 * another. The bank, branch and number alone do not, once a read scope spans several businesses
 * (a user with access to more than one, or an "all businesses" read): two of them can each have an
 * account with the same three.
 */
const getOwnedBankAccounts = sql<IGetOwnedBankAccountsQuery>`
  SELECT fa.id, fa.owner_id, fa.account_number, fba.bank_number, fba.branch_number
  FROM accounter_schema.financial_accounts fa
  JOIN accounter_schema.financial_bank_accounts fba ON fba.id = fa.id;`;

const getOwnedBankAccountsByIds = sql<IGetOwnedBankAccountsByIdsQuery>`
  SELECT fa.id, fa.owner_id, fa.account_number, fba.bank_number, fba.branch_number
  FROM accounter_schema.financial_accounts fa
  JOIN accounter_schema.financial_bank_accounts fba ON fba.id = fa.id
  WHERE fa.id IN $$accountIds;`;

const updateBankAccount = sql<IUpdateBankAccountQuery>`
  UPDATE accounter_schema.financial_bank_accounts
  SET
  bank_number =COALESCE(
    $bankNumber,
    bank_number
  ),
  branch_number =COALESCE(
    $branchNumber,
    branch_number
  ),
  iban =COALESCE(
    $iban,
    iban
  ),
  swift_code =COALESCE(
    $swiftCode,
    swift_code
  ),
  extended_bank_number =COALESCE(
    $extendedBankNumber,
    extended_bank_number
  ),
  party_preferred_indication =COALESCE(
    $partyPreferredIndication,
    party_preferred_indication
  ),
  party_account_involvement_code =COALESCE(
    $partyAccountInvolvementCode,
    party_account_involvement_code
  ),
  account_deal_date =COALESCE(
    $accountDealDate,
    account_deal_date
  ),
  account_update_date =COALESCE(
    $accountUpdateDate,
    account_update_date
  ),
  meteg_doar_net =COALESCE(
    $metegDoarNet,
    meteg_doar_net
  ),
  kod_harshaat_peilut =COALESCE(
    $kodHarshaatPeilut,
    kod_harshaat_peilut
  ),
  account_closing_reason_code =COALESCE(
    $accountClosingReasonCode,
    account_closing_reason_code
  ),
  account_agreement_opening_date =COALESCE(
    $accountAgreementOpeningDate,
    account_agreement_opening_date
  ),
  service_authorization_desc =COALESCE(
    $serviceAuthorizationDesc,
    service_authorization_desc
  ),
  branch_type_code =COALESCE(
    $branchTypeCode,
    branch_type_code
  ),
  mymail_entitlement_switch =COALESCE(
    $mymailEntitlementSwitch,
    mymail_entitlement_switch
  ),
  product_label =COALESCE(
    $productLabel,
    product_label
  )
  WHERE
    id = $bankAccountId
  RETURNING *;
`;

const insertBankAccounts = sql<IInsertBankAccountsQuery>`
  INSERT INTO accounter_schema.financial_bank_accounts (
    id,
    bank_number,
    branch_number,
    iban,
    swift_code,
    extended_bank_number,
    party_preferred_indication,
    party_account_involvement_code,
    account_deal_date,
    account_update_date,
    meteg_doar_net,
    kod_harshaat_peilut,
    account_closing_reason_code,
    account_agreement_opening_date,
    service_authorization_desc,
    branch_type_code,
    mymail_entitlement_switch,
    product_label,
    owner_id
  )
  VALUES $$bankAccounts(
    id!,
    bankNumber!,
    branchNumber!,
    iban,
    swiftCode,
    extendedBankNumber,
    partyPreferredIndication,
    partyAccountInvolvementCode,
    accountDealDate,
    accountUpdateDate,
    metegDoarNet,
    kodHarshaatPeilut,
    accountClosingReasonCode,
    accountAgreementOpeningDate,
    serviceAuthorizationDesc,
    branchTypeCode,
    mymailEntitlementSwitch,
    productLabel,
    ownerId!
  )
  RETURNING *;`;

const deleteBankAccount = sql<IDeleteBankAccountQuery>`
    DELETE FROM accounter_schema.financial_bank_accounts
    WHERE id = $bankAccountId
    RETURNING id;
  `;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FinancialBankAccountsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchFinancialBankAccountsByIds(bankAccountIds: readonly string[]) {
    const accounts = await getFinancialBankAccountsByIds.run(
      {
        bankAccountIds,
      },
      this.db,
    );
    return findByKeys(bankAccountIds, accounts, account => account.id);
  }

  public getFinancialBankAccountByIdLoader = new DataLoader((bankAccountIds: readonly string[]) =>
    this.batchFinancialBankAccountsByIds(bankAccountIds),
  );

  private allFinancialBankAccountsCache: Promise<IGetAllFinancialBankAccountsResult[]> | null =
    null;
  public getAllFinancialBankAccounts() {
    if (this.allFinancialBankAccountsCache) {
      return this.allFinancialBankAccountsCache;
    }
    const result = getAllFinancialBankAccounts.run(undefined, this.db).then(accounts => {
      accounts.map(account => {
        this.getFinancialBankAccountByIdLoader.prime(account.id, account);
      });
      return accounts;
    });
    this.allFinancialBankAccountsCache = result;
    return result;
  }

  private async batchOwnedBankAccountsByIds(accountIds: readonly string[]) {
    const accounts = await getOwnedBankAccountsByIds.run({ accountIds }, this.db);
    return findByKeys(accountIds, accounts, account => account.id);
  }

  /** A bank account with its owner, number, bank and branch; undefined for any other account. */
  public getOwnedBankAccountByIdLoader = new DataLoader((accountIds: readonly string[]) =>
    this.batchOwnedBankAccountsByIds(accountIds),
  );

  private allOwnedBankAccountsCache: Promise<IGetOwnedBankAccountsResult[]> | null = null;
  /**
   * Every bank account the request can read, each with its owner — see `getOwnedBankAccounts`
   * for why a lookup by bank, branch and number has to key by owner too. Cached per request.
   */
  public getAllOwnedBankAccounts() {
    this.allOwnedBankAccountsCache ??= getOwnedBankAccounts
      .run(undefined, this.db)
      .then(accounts => {
        for (const account of accounts) {
          this.getOwnedBankAccountByIdLoader.prime(account.id, account);
        }
        return accounts;
      });
    return this.allOwnedBankAccountsCache;
  }

  public async updateBankAccount(params: IUpdateBankAccountParams) {
    const updatedAccounts = await updateBankAccount.run(params, this.db);
    const updatedAccount = updatedAccounts[0];
    if (updatedAccount) {
      this.invalidateById(updatedAccount.id);
    }
    return updatedAccount;
  }

  public async deleteBankAccount(params: IDeleteBankAccountParams) {
    const result = await deleteBankAccount.run(params, this.db);
    if (params.bankAccountId) {
      this.invalidateById(params.bankAccountId);
    }
    return result;
  }

  public async insertBankAccounts(params: IInsertBankAccountsParams, client?: PoolClient) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const bankAccountsWithOwnerId = params.bankAccounts.map(account =>
      reassureOwnerIdExists(account, ownerId),
    );
    const result = await insertBankAccounts.run(
      { bankAccounts: bankAccountsWithOwnerId },
      client ?? this.db,
    );
    this.clearCache();
    return result;
  }

  public invalidateById(bankAccountId: string) {
    this.getFinancialBankAccountByIdLoader.clear(bankAccountId);
    this.getOwnedBankAccountByIdLoader.clear(bankAccountId);
    this.allFinancialBankAccountsCache = null;
    this.allOwnedBankAccountsCache = null;
  }

  public clearCache() {
    this.getFinancialBankAccountByIdLoader.clearAll();
    this.getOwnedBankAccountByIdLoader.clearAll();
    this.allFinancialBankAccountsCache = null;
    this.allOwnedBankAccountsCache = null;
  }
}
