import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " A draft of the opening reclassification entry of accumulated depreciation (פחת שנצבר) for the request's business at 1 January of a tax year: when depreciation categories (asset groups) get their own accumulated depreciation account from that year (depreciationCategoryAccounts), the accumulated depreciation of earlier years still sits on the old account, and this shows the entry that moves it, per pair of accounts. It posts nothing: the lines are for the bookkeeper to copy into a manual entry dated 1 January. Without that entry the balance sheet and form 6111 show the earlier years on the old account, and a later sale or write-off of an older asset, which debits the asset's whole accumulated depreciation to the new account, leaves the new account wrong. Amounts come from the asset records, as the depreciation report computes them, less what ledger records dated from that 1 January on already moved between the same accounts "
    depreciationOpeningReclassificationDraft(
      " the tax year whose 1 January the entry is dated, usually the first year of the category accounts; 2000 to 2100 "
      year: Int!
    ): DepreciationOpeningReclassificationDraft!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The draft opening reclassification entry of accumulated depreciation at 1 January of a tax year. Nothing in it is posted "
  type DepreciationOpeningReclassificationDraft {
    " built from the business and the year "
    id: ID!
    " the tax year "
    year: Int!
    " the date of the entry: 1 January of the year "
    date: TimelessDate!
    " every depreciation category with accumulated depreciation at that date, with the account it was booked to before and the one it is booked to from this year "
    groups: [DepreciationOpeningReclassificationGroup!]!
    " the lines of the entry, one per pair of accounts; empty when no category changes account in this year or everything was already moved. Each line debits one account and credits another with the same amount "
    lines: [DepreciationOpeningReclassificationLine!]!
    " for each account the categories were booked to before: its ledger balance at 31 December of the year before against the asset records, to show what the asset records do not explain (manual entries, earlier transfers by hand) "
    balances: [DepreciationOpeningReclassificationBalance!]!
    " ledger records dated from 1 January of the year on that already move an amount between two of the accounts of the lines; the lines are net of them. One that moves a category's share of a year's depreciation, and not its opening balance, is counted twice once that year's depreciation charge is regenerated with the category accounts, and should be removed "
    postedTransfers: [DepreciationPostedTransfer!]!
  }

  " A depreciation category in the opening reclassification draft "
  type DepreciationOpeningReclassificationGroup {
    " the depreciation category (asset group) "
    category: DepreciationCategory!
    " accumulated depreciation of the category's assets at 1 January of the year, from the asset records, in local currency "
    openingAccumulatedDepreciation: FinancialAmount!
    " the accumulated depreciation account the category was booked to in the year before "
    accountBefore: TaxCategory!
    " the accumulated depreciation account the category is booked to from this year; the same as accountBefore when nothing changes "
    accountFrom: TaxCategory!
  }

  " A line of the draft entry: debit one account, credit the other, same amount "
  type DepreciationOpeningReclassificationLine {
    " the account to debit: the old accumulated depreciation account (the new one when more was already moved than the asset records give) "
    debitAccount: TaxCategory!
    " the account to credit "
    creditAccount: TaxCategory!
    " the amount still to move, in local currency: openingAccumulatedDepreciation less alreadyTransferred, as a positive amount; zero when everything was already moved "
    amount: FinancialAmount!
    " what the asset records say belongs on the new account at 1 January: the opening accumulated depreciation of the categories that move between these two accounts "
    openingAccumulatedDepreciation: FinancialAmount!
    " what posted ledger records dated from 1 January on already moved from the old account to the new one, net of moves the other way "
    alreadyTransferred: FinancialAmount!
  }

  " An accumulated depreciation account at 31 December of the year before: ledger against asset records "
  type DepreciationOpeningReclassificationBalance {
    " the account "
    account: TaxCategory!
    " its credit balance in the ledger at 31 December of the year before, in local currency "
    ledgerBalance: FinancialAmount!
    " accumulated depreciation at that date of the assets of the categories booked to it, from the asset records "
    assetBasedBalance: FinancialAmount!
    " ledgerBalance less assetBasedBalance: what the asset records do not explain "
    difference: FinancialAmount!
  }

  " A posted ledger record that moves an amount between two accumulated depreciation accounts "
  type DepreciationPostedTransfer {
    " the ledger record ID "
    id: UUID!
    " the charge the record belongs to "
    chargeId: UUID
    " the record's date "
    date: TimelessDate!
    " the account debited "
    debitAccount: TaxCategory!
    " the account credited "
    creditAccount: TaxCategory!
    " the amount, in local currency "
    amount: FinancialAmount!
    " the record's description "
    description: String
  }
`;
