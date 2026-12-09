import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The businesses the caller belongs to and the businesses this request reads from. When the read scope is exactly one business it also carries that business's currencies, ledger lock date, locality and financial-accounts businesses; otherwise those fields are null. Use adminContext for the full registry of accounting roles. "
    userContext: UserContext @requiresAuth
  }

  " a business the authenticated user belongs to " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- identified by (user, business); no single id
  type BusinessMembership {
    businessId: UUID!
    " id of the caller's role in that business, for example business_owner or accountant "
    role: String!
    " name of the business; null when the business is outside the read scope of this request "
    businessName: String
  }

  " user context "
  type UserContext {
    " all businesses the user belongs to "
    memberships: [BusinessMembership!]!
    " the businesses this request is authorized to read from "
    activeReadScope: [UUID!]!
    " the currency the books are kept in. This field and the ones below describe a single business: they are populated only when the active read scope is exactly one business; otherwise null "
    defaultLocalCurrency: Currency
    " the fiat currency crypto-currency amounts are converted to "
    defaultCryptoConversionFiatCurrency: Currency
    " the ledger lock date: charges dated on or before it are locked and their ledger is not regenerated. Null also when no lock is set "
    ledgerLock: TimelessDate
    " ids of the businesses that stand for the institutions holding the financial accounts (banks, card companies, crypto exchanges and wallets, securities), plus the bank-deposit business "
    financialAccountsBusinessesIds: [UUID!]
    " the general foreign-securities business, the fallback counterparty for a securities trade "
    foreignSecuritiesBusinessId: UUID
    " country of the business, as a three-letter country code (ISR for Israel) "
    locality: String
  }
`;
