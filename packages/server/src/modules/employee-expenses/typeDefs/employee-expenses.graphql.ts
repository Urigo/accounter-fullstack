import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The caller's own expenses in the current business: what they paid for it on a business trip or in the office, and how far each one got, from draft to paid back. Null when the caller's login is not linked to an employee. For any member, an employee included "
    myExpenses: MyExpenses @requiresAuth
    " Expenses that employees paid for the business (Hebrew: החזר הוצאות), newest first, to approve, correct and pay back. Drafts are left out, because the employee is still writing them "
    employeeExpenses(filters: EmployeeExpensesFilter): [EmployeeExpense!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The types of expense an employee can choose from, in the order they are offered. Types that are no longer offered come too, with isActive false. Empty until setUpEmployeeExpenses or saveEmployeeExpenseType creates them "
    employeeExpenseTypes: [EmployeeExpenseKind!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The people whose expenses the business can pay back, by name: its workers, the employees of a connected NetSuite account, whoever addExpenseEmployee added, and anyone who already travelled or had an expense "
    expenseEmployees: [ExpenseEmployee!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Save one of the caller's own expenses: a new one, or a change of one that nobody approved yet. The input holds the whole expense: a field left out is empty afterwards. A receipt left out keeps the one saved before. With submit it goes to the approver; without it, it is a draft, even when it was sent before "
    saveMyExpense(
      input: EmployeeExpenseInput!
      " a photo or PDF of the receipt "
      receipt: FileScalar
      submit: Boolean
    ): EmployeeExpense! @requiresAuth
    " Read a receipt and suggest the details of an expense from it. Stores nothing "
    readMyReceipt(receipt: FileScalar!): ReceiptDetails! @requiresAuth
    " Send drafts of the caller's own to be approved, all of them or none "
    submitMyExpenses(ids: [UUID!]!): [EmployeeExpense!]! @requiresAuth
    " Delete an expense of the caller's own that nobody approved yet "
    deleteMyExpense(id: UUID!): Boolean! @requiresAuth
    " Open a business trip for the caller, who is its traveller, so that expenses can be entered on it. The trip is named after the traveller and the day of departure "
    openMyBusinessTrip(input: OpenMyBusinessTripInput!): MyBusinessTrip! @requiresAuth
    " Approve expenses of employees whose manager the caller is, all of them or none. They then wait for the bookkeeper. Refused when one of them changed after it was read "
    approveTeamExpenses(expenses: [ExpenseToApproveInput!]!): [EmployeeExpense!]! @requiresAuth
    " Send an expense back to an employee whose manager the caller is, with the reason "
    rejectTeamExpense(id: UUID!, reason: String!): EmployeeExpense! @requiresAuth

    " Enter an expense for an employee, or correct one that is not approved yet. It then waits for approval. The input holds the whole expense: a field left out is empty afterwards. A receipt left out keeps the one saved before "
    saveEmployeeExpense(
      employeeId: UUID!
      input: EmployeeExpenseInput!
      receipt: FileScalar
    ): EmployeeExpense! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Approve expenses and book them, all of them or none. Each one gets a charge of its own with an invoice from the employee that carries the receipt; an expense of a trip is also added to the trip. An expense whose employee has a manager needs the manager's approval first, unless the business owner approves it. Refused when one of them changed after it was read, or when the employee was taken off the trip it was made on. When an expense has VAT, the employee is reported to the VAT authority as petty cash from then on, unless their business says otherwise "
    approveEmployeeExpenses(expenses: [ExpenseToApproveInput!]!): [EmployeeExpense!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Send an expense that is not approved yet back to the employee, with the reason "
    rejectEmployeeExpense(id: UUID!, reason: String!): EmployeeExpense!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Take back the approval of an expense: its charge, invoice and trip expense are deleted, and it waits for approval again. Refused once it was paid back or sent to NetSuite, or when its charge holds something else "
    undoEmployeeExpenseApproval(id: UUID!): EmployeeExpense!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Record that approved expenses were paid back to the employees on a date, or take that back by leaving the date out. An expense whose charge holds the bank transfer to the employee, or was refunded with a salary, counts as paid without this "
    markEmployeeExpensesPaid(ids: [UUID!]!, paidAt: TimelessDate): [EmployeeExpense!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])

    " Start with a common list of expense types, named in the given language. Does nothing when the business already has types. When the owner calls it and the business has no tax category for business trips yet (businessTripTaxCategory of the admin context), it creates one and sets it, without a sort code: the bookkeeper gives it one, so that the reports place it. Returns the types "
    setUpEmployeeExpenses(language: ExpenseTypesLanguage!): [EmployeeExpenseKind!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Add a type of expense, or change one. Turn isActive off to stop offering a type: expenses that have it keep it "
    saveEmployeeExpenseType(input: EmployeeExpenseTypeInput!): EmployeeExpenseKind!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Add a person whose expenses the business pays back: one of its businesses, or a new one with the name. Workers of the payroll and employees of a connected NetSuite account are listed without this "
    addExpenseEmployee(
      " an existing business record of the person; leave out to create one from the name "
      businessId: UUID
      name: String
      email: String
    ): ExpenseEmployee! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Choose who approves an employee's expenses before the bookkeeper does. Without a manager, they go straight to the bookkeeper "
    setExpenseManager(employeeId: UUID!, managerId: UUID): ExpenseEmployee!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Invite an employee to sign in and enter their own expenses. They see their own expenses and payroll, and nothing else of the business. Someone who already signs in to the business is linked at once "
    inviteExpenseEmployee(
      employeeId: UUID!
      email: String!
      " the address belongs to somebody who was removed from the business: invite them all the same "
      inviteRemovedMember: Boolean
    ): InviteExpenseEmployeePayload! @requiresSignIn @requiresRole(role: "business_owner")
  }

  " result of inviteExpenseEmployee "
  type InviteExpenseEmployeePayload {
    employee: ExpenseEmployee!
    " the invitation, with its one-time token for the link /accept-invitation/<token>. When its emailSent is false, give the link to the employee yourself. Null when the email already signs in to this business: the employee was then linked to that login "
    invitation: InvitationPayload
  }

  " an employee's own expenses, and what they need to enter one "
  type MyExpenses {
    employee: ExpenseEmployee!
    " newest first "
    expenses: [EmployeeExpense!]!
    " trips the employee travels on, latest departure first "
    trips: [MyBusinessTrip!]!
    " the types that are offered "
    types: [EmployeeExpenseKind!]!
    " expenses of employees whose manager the caller is, waiting for their approval, oldest first "
    team: [EmployeeExpense!]!
  }

  " a business trip as its traveller sees it "
  type MyBusinessTrip {
    " of this traveller on this trip: each traveller has dates of their own "
    id: ID!
    businessTripId: UUID!
    name: String!
    destination: Country
    destinationCity: String
    purpose: String
    " the day the traveller left "
    fromDate: TimelessDate
    " the day the traveller came back "
    toDate: TimelessDate
  }

  " the trip an employee opens for themself "
  input OpenMyBusinessTripInput {
    " country as a 3-letter country code (ISO 3166-1 alpha-3, e.g. USA), as listed by allCountries "
    destinationCode: String!
    destinationCity: String
    " what the trip is for, such as a conference or a customer "
    purpose: String!
    " the day of departure (YYYY-MM-DD) "
    fromDate: TimelessDate!
    " the day of return (YYYY-MM-DD) "
    toDate: TimelessDate!
  }

  " a person whose expenses the business pays back "
  type ExpenseEmployee {
    " id of the employee's business record "
    id: UUID!
    name: String!
    email: String
    " whether the employee signs in and enters their own expenses "
    hasLogin: Boolean!
    invitationPending: Boolean!
    " who approves their expenses before the bookkeeper; null when nobody does "
    managerId: UUID
    managerName: String
    " the business trips they travel on, latest first "
    trips: [MyBusinessTrip!]!
  }

  " an expense an employee paid for the business "
  type EmployeeExpense {
    id: UUID!
    employeeId: UUID!
    employeeName: String!
    type: EmployeeExpenseKind!
    " the day it was paid "
    date: TimelessDate!
    " what the employee paid, VAT included "
    amount: FinancialAmount!
    " the VAT within the amount that the business can deduct; null when there is none "
    vat: FinancialAmount
    " who was paid "
    merchant: String
    " what it was for "
    description: String
    " the trip it was made on; null for an expense in the office "
    businessTripId: UUID
    businessTripName: String
    " nights the hotel bill covers "
    nights: Int
    flightClass: FlightClass
    " first class flights: the price of a business class ticket on the same flight, in USD "
    businessClassPriceUsd: Float
    " days the car was rented for "
    rentalDays: Int
    " fuel for a rented car, with no rental days of its own "
    isFuel: Boolean!
    receiptUrl: URL
    receiptImageUrl: URL
    status: EmployeeExpenseStatus!
    source: EmployeeExpenseSource!
    submittedAt: DateTime
    " whether the employee's manager has to approve it before the bookkeeper "
    waitsForManager: Boolean!
    managerApprovedAt: DateTime
    " when the bookkeeper approved or returned it "
    decidedAt: DateTime
    " why it was sent back; null unless it was "
    rejectionReason: String
    " the day the employee got the money back; null until then "
    paidAt: TimelessDate
    " somebody marked it as paid back, which markEmployeeExpensesPaid can take back; false when a bank transfer, a salary or NetSuite says it was paid "
    isMarkedPaid: Boolean!
    " another expense has the same receipt, or the same employee, day and amount "
    possibleDuplicate: Boolean!
    " when anything about it last changed; to be sent with its approval "
    updatedAt: DateTime!
    " where it is booked; null until it is approved "
    charge: Charge @requiresAnyRole(roles: ["business_owner", "accountant"])
    businessTrip: BusinessTrip @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " how far an employee's expense got "
  enum EmployeeExpenseStatus {
    " the employee is still writing it "
    DRAFT
    " waits for the manager or the bookkeeper "
    SUBMITTED
    " sent back to the employee with a reason "
    REJECTED
    " approved and booked, not paid back yet "
    APPROVED
    " paid back to the employee "
    PAID
  }

  " where an employee's expense was entered "
  enum EmployeeExpenseSource {
    ACCOUNTER
    " a line of an expense report or a journal entry of the connected NetSuite account "
    NETSUITE
  }

  " which employee expenses to list. Every field that is set narrows the list "
  input EmployeeExpensesFilter {
    statuses: [EmployeeExpenseStatus!]
    employeeIds: [UUID!]
    businessTripIds: [UUID!]
    " true for expenses of business trips only, false for expenses in the office only "
    onTrip: Boolean
    " paid by the employee on this day or later (YYYY-MM-DD) "
    fromDate: TimelessDate
    " paid by the employee on this day or earlier (YYYY-MM-DD) "
    toDate: TimelessDate
  }

  " an expense somebody approves, as they read it "
  input ExpenseToApproveInput {
    id: UUID!
    " updatedAt of the expense when it was read, so that nobody approves what they did not see "
    updatedAt: DateTime!
  }

  " an expense as it is entered "
  input EmployeeExpenseInput {
    " the expense to change; leave out for a new one "
    id: UUID
    typeId: UUID!
    " the trip it was made on; leave out for an expense in the office "
    businessTripId: UUID
    " the day it was paid (YYYY-MM-DD) "
    date: TimelessDate!
    " what the employee paid, VAT included "
    amount: FinancialAmountInput!
    " the VAT on the receipt, in the local currency; only an expense in the local currency can have it "
    vat: Float
    " who was paid "
    merchant: String
    " what it was for "
    description: String
    " nights the hotel bill covers; needed to submit a hotel bill "
    nights: Int
    " needed to submit a flight "
    flightClass: FlightClass
    " first class flights: the price of a business class ticket on the same flight, in USD "
    businessClassPriceUsd: Float
    " days the car was rented for; needed to submit a car rental "
    rentalDays: Int
    " fuel for a rented car, with no rental days of its own "
    isFuel: Boolean
  }

  " what was read from a receipt; whatever could not be read is null "
  type ReceiptDetails {
    date: TimelessDate
    amount: Float
    currency: Currency
    vat: Float
    merchant: String
    description: String
  }

  " a type of expense an employee can choose "
  type EmployeeExpenseKind {
    id: UUID!
    name: String!
    scope: EmployeeExpenseScope!
    " what it counts as on a trip, which decides its tax ceiling; null for a type that is only for the office "
    tripCategory: BusinessTripExpenseCategories
    needsReceipt: Boolean!
    isActive: Boolean!
    " place in the list, lowest first "
    position: Int!
    " where an expense in the office is booked; an expense of a trip goes to the tax category of business trips "
    taxCategory: TaxCategory @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " where a type of expense is offered "
  enum EmployeeExpenseScope {
    " for expenses in the office only "
    LOCAL
    " for expenses of business trips only "
    TRIP
    BOTH
  }

  " a type of expense as it is saved. A field that is left out keeps its value, or its default on a new type "
  input EmployeeExpenseTypeInput {
    " the type to change; leave out for a new one "
    id: UUID
    " needed for a new type "
    name: String
    " BOTH by default "
    scope: EmployeeExpenseScope
    " needed unless the type is only for the office "
    tripCategory: BusinessTripExpenseCategories
    " where an expense in the office is booked "
    taxCategoryId: UUID
    " true by default "
    needsReceipt: Boolean
    " false to stop offering it "
    isActive: Boolean
    position: Int
  }

  " the language to name the common expense types in "
  enum ExpenseTypesLanguage {
    ENGLISH
    HEBREW
  }

  extend type BusinessTrip {
    " expenses the travellers paid and sent in themselves, newest first; what they are still writing is left out. Approved ones are also among the trip's expenses; the rest are not in its totals yet. Not available to agents, because employees write the texts "
    employeeExpenses: [EmployeeExpense!]! @requiresAnyRole(roles: ["business_owner", "accountant"])
  }
`;
