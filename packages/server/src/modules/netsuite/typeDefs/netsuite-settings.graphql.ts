import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    "How the current business works with its connected Oracle NetSuite account: whether approved employee expenses become expense reports or journal entries, on which accounts and tax codes, when they are due, and what is still to be set up. Null when no NetSuite account is connected"
    netSuiteSettings: NetSuiteSettings
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "The employees of the connected NetSuite account, by name, each with the person in Accounter they are linked to. From the stored copy that refreshNetSuiteLists brings up to date. Empty when no NetSuite account is connected"
    netSuiteEmployees: [NetSuiteEmployeeLink!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    "Read the lists of the connected NetSuite account again: subsidiaries, accounts, expense categories, tax codes, employees and forms. The settings screens choose from a stored copy of them. Changes nothing in NetSuite"
    refreshNetSuiteLists: NetSuiteSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Change how the current business works with NetSuite. A field left out keeps its value, and null clears it. Changes nothing in NetSuite, and nothing that was already sent there"
    saveNetSuiteSettings(input: NetSuiteSettingsInput!): NetSuiteSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Choose which NetSuite expense category, account and tax codes each type of expense is booked with. Types that are not listed keep theirs, and so do fields that are left out"
    saveNetSuiteExpenseMappings(mappings: [NetSuiteExpenseMappingInput!]!): NetSuiteSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Add a type of expense for each of these NetSuite expense categories that has none yet, named after it and mapped to it"
    addExpenseTypesFromNetSuite(categoryIds: [ID!]!): NetSuiteSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Choose the accounts that book what another company of the group owes this business for the trips it is charged for. A field that is left out stays as it is. Changes nothing in NetSuite"
    saveNetSuiteGroupCompany(input: NetSuiteGroupCompanyInput!): NetSuiteSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Bring employees of the NetSuite account into Accounter. Each is linked to the person with the same email address or name when there is exactly one, and otherwise added as a new person. Their supervisor becomes the manager who approves their expenses, when that person is linked too and nobody chose a manager yet"
    importNetSuiteEmployees(netSuiteEmployeeIds: [ID!]!): [NetSuiteEmployeeLink!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    "Link an employee of the NetSuite account to a person in Accounter, or leave employeeId out to remove the link. Expenses that were already sent or brought in stay as they are"
    linkNetSuiteEmployee(netSuiteEmployeeId: ID!, employeeId: UUID): NetSuiteEmployeeLink!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  "How a business works with its NetSuite account. A field that is null was not chosen"
  type NetSuiteSettings {
    "The NetSuite account ID"
    id: ID!
    accountId: String!
    "What approved expenses become in NetSuite"
    expenseTarget: NetSuiteExpenseTarget!
    "The subsidiary whose books this business is. When it is set, only its expense reports, entries and bills are read"
    subsidiaryId: ID
    "The payable account that owes employees. A journal entry needs it; an expense report takes NetSuite's own default without it"
    employeePayableAccountId: ID
    "The NetSuite form expense reports are made with. Null until one is chosen: they are then made with the default one of forms, and without one with the form that NetSuite prefers"
    expenseReportFormId: ID
    "The NetSuite form journal entries are made with, chosen the same way"
    journalFormId: ID
    "The NetSuite form bill payments are made with, chosen the same way"
    paymentFormId: ID
    "The tax code of expenses on business trips, unless their type has its own"
    tripTaxCodeId: ID
    "The tax code of expenses in the office, unless their type has its own"
    localTaxCodeId: ID
    "Whether what is sent goes straight into NetSuite's books, without waiting for an approval there"
    approveOnSend: Boolean!
    "How the day expenses are paid back is set"
    dueRule: NetSuiteDueRule!
    "The number of days, or the day of the month, that dueRule needs"
    dueValue: Int
    "Which currency employees are paid back in"
    payIn: NetSuitePayIn!
    "Percent added to the representative exchange rate when what an employee spent is converted"
    rateMarkup: Float!
    "The account that the part of a trip above the tax ceilings is moved to (Hebrew: הוצאות עודפות). Without it, nothing is moved"
    excessAccountId: ID
    "The bank or clearing account payments are made from: NetSuite takes only the types Bank and Credit Card"
    paymentAccountId: ID
    "The payable account of vendors, which narrows the open bills to those on it"
    vendorPayableAccountId: ID
    "The 8-digit institution code of the MASAV files the business pays with"
    masavInstitutionCode: String
    "The 5-digit sender code of the MASAV files the business pays with"
    masavSenderCode: String
    "How the names of the payees are written in the MASAV files the business pays with, which has to be what its bank reads"
    masavTextEncoding: MasavTextEncoding!
    "When the lists below were last read from NetSuite; null until refreshNetSuiteLists runs"
    listsRefreshedAt: DateTime
    subsidiaries: [NetSuiteSubsidiary!]!
    "The chart of accounts, by account number"
    accounts: [NetSuiteLedgerAccount!]!
    "The expense categories that the chosen subsidiary can use; all of them before one is chosen"
    expenseCategories: [NetSuiteExpenseCategory!]!
    taxCodes: [NetSuiteTaxCode!]!
    "The forms that the records Accounter writes can be made with"
    forms: [NetSuiteForm!]!
    "What each type of expense is booked with, one for every type"
    expenseMappings: [NetSuiteExpenseMapping!]!
    "The other companies of the group: the subsidiaries of the NetSuite account that trips can be charged to with chargeBusinessTripToCompany. Empty until the subsidiary of this business is chosen"
    groupCompanies: [NetSuiteGroupCompany!]!
    "What is still to be done before expenses can be sent, in the order to do it. Empty when everything is ready"
    missing: [NetSuiteSetupStep!]!
  }

  "How Hebrew names are written in a MASAV file. Banks differ: where one shows them garbled, another choice fixes it. Amounts and accounts do not depend on it"
  enum MasavTextEncoding {
    "The old 7-bit code, in which Hebrew letters are Latin capitals: the choice called MASAV in NetSuite, which its guide recommends for MASAV's own site"
    MASAV_7BIT
    "Hebrew DOS, code page 862"
    CP862
    "Hebrew Windows, code page 1255"
    WINDOWS_1255
    UTF_8
  }

  "What approved employee expenses become in NetSuite"
  enum NetSuiteExpenseTarget {
    "an expense report of the employee"
    EXPENSE_REPORT
    "a journal entry that debits the expenses and owes the employee on a payable account"
    JOURNAL_ENTRY
  }

  "When employees are paid back"
  enum NetSuiteDueRule {
    "due on the date of the report"
    SAME_DAY
    "due a number of days after it"
    NET_DAYS
    "due on a day of the next month, such as the day salaries are paid"
    NEXT_MONTH_DAY
  }

  "The currency employees are paid back in"
  enum NetSuitePayIn {
    "the local currency of the business"
    LOCAL
    "the currency they spent, in a report of its own for each currency"
    SPENT
  }

  "Something to set up before expenses can go to NetSuite"
  enum NetSuiteSetupStep {
    "read NetSuite's lists with refreshNetSuiteLists"
    LISTS
    "choose the account that owes employees"
    EMPLOYEE_PAYABLE_ACCOUNT
    "add types of expense"
    EXPENSE_TYPES
    "choose what the types of expense are booked with"
    EXPENSE_MAPPINGS
    "link employees"
    EMPLOYEES
  }

  "An account of NetSuite's chart of accounts"
  type NetSuiteLedgerAccount {
    "NetSuite internal id"
    id: ID!
    "The account number bookkeepers know it by"
    number: String
    name: String!
    "NetSuite's account type, e.g. AcctPay, Bank, CredCard, Expense"
    type: String
    "Set for an account that holds one currency only"
    currency: String
    "The subsidiaries that use the account"
    subsidiaryIds: [ID!]!
    isInactive: Boolean!
  }

  "A NetSuite tax code, which sets how much VAT a line has and how it is reported"
  type NetSuiteTaxCode {
    "NetSuite internal id"
    id: ID!
    name: String!
    "in percent, e.g. 18"
    rate: Float
    "The subsidiaries that can use it on what they buy. Empty for a code of sales only"
    subsidiaryIds: [ID!]!
    isInactive: Boolean!
  }

  "A form of the NetSuite account. It decides which fields a record that is made with it keeps, so on another form than an Israeli one NetSuite loses Israeli fields, such as the number of receipts for the detailed VAT file"
  type NetSuiteForm {
    "NetSuite internal id"
    id: ID!
    name: String!
    "What is made with it"
    recordType: NetSuiteFormRecord!
    "Whether records are made with it as long as no form is chosen for them. It is the form that NetSuite's Israeli localization brings"
    isDefault: Boolean!
  }

  "The NetSuite records that are made with a form"
  enum NetSuiteFormRecord {
    EXPENSE_REPORT
    JOURNAL_ENTRY
    BILL_PAYMENT
  }

  "What a type of expense is booked with in NetSuite"
  type NetSuiteExpenseMapping {
    "The id of the expense type"
    id: ID!
    type: EmployeeExpenseKind!
    "The expense category, for expense reports"
    categoryId: ID
    "The account, for journal entries. The account of the category when none is chosen"
    accountId: ID
    "The tax code on business trips, in place of the general one"
    tripTaxCodeId: ID
    "The tax code in the office, in place of the general one"
    localTaxCodeId: ID
  }

  "Another company of the group, and the accounts that book what it owes this business for the trips it is charged for"
  type NetSuiteGroupCompany {
    "The NetSuite id of the subsidiary"
    id: ID!
    name: String!
    "The currency of its books"
    currency: String
    "In the books of this business: the account the company owes it on"
    receivableAccountId: ID
    "In the books of the company: the account it owes this business on"
    payableAccountId: ID
  }

  "An employee of the NetSuite account, and who they are in Accounter"
  type NetSuiteEmployeeLink {
    "NetSuite internal id"
    id: ID!
    name: String!
    email: String
    subsidiaryId: ID
    isInactive: Boolean!
    "The person in Accounter; null until the employee is linked"
    employee: ExpenseEmployee
  }

  "Which NetSuite settings to change"
  input NetSuiteSettingsInput {
    expenseTarget: NetSuiteExpenseTarget
    subsidiaryId: ID
    employeePayableAccountId: ID
    expenseReportFormId: ID
    journalFormId: ID
    paymentFormId: ID
    tripTaxCodeId: ID
    localTaxCodeId: ID
    approveOnSend: Boolean
    dueRule: NetSuiteDueRule
    "from 0 to 365 days for NET_DAYS, a day from 1 to 31 for NEXT_MONTH_DAY"
    dueValue: Int
    payIn: NetSuitePayIn
    "in percent, from -10 to 10"
    rateMarkup: Float
    excessAccountId: ID
    paymentAccountId: ID
    vendorPayableAccountId: ID
    "8 digits"
    masavInstitutionCode: String
    "5 digits"
    masavSenderCode: String
    masavTextEncoding: MasavTextEncoding
  }

  "The accounts another company of the group is charged on. NetSuite keeps what companies owe each other on receivable and payable accounts, and on other accounts of assets and liabilities. A field that is left out stays as it is, and null clears it"
  input NetSuiteGroupCompanyInput {
    "The NetSuite id of the company"
    subsidiaryId: ID!
    "The account in the books of this business"
    receivableAccountId: ID
    "The account in the books of the company"
    payableAccountId: ID
  }

  "What a type of expense is booked with. A field that is left out stays as it is, and null clears it"
  input NetSuiteExpenseMappingInput {
    typeId: UUID!
    categoryId: ID
    accountId: ID
    tripTaxCodeId: ID
    localTaxCodeId: ID
  }
`;
