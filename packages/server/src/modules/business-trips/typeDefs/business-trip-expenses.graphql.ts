import { gql } from 'graphql-modules';

export default gql`
  " An expense of a business trip, in one of five categories (flight, accommodation, travel and subsistence, car rental, other). It is backed either by bank or card transactions matched to it, or by a manually entered payment that an employee made out of pocket. "
  interface BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses (the charge generated for the employee payment is not listed) "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee (Hebrew: שולם על ידי העובד) "
    payedByEmployee: Boolean
  }

  " an accommodation (lodging) expense of a business trip. Shared fields are described on BusinessTripExpense "
  type BusinessTripAccommodationExpense implements BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean

    " country of the accommodation "
    country: Country
    " total nights this expense paid for. The trip summary needs it, and needs the nights in attendeesStay to add up to it "
    nightsCount: Int
    " which trip attendees stayed, and for how many nights each "
    attendeesStay: [BusinessTripAttendeeStay!]!
  }

  " a flight expense of a business trip. Shared fields are described on BusinessTripExpense "
  type BusinessTripFlightExpense implements BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean

    " ordered stops of the flight, origin first (free text) "
    path: [String!]
    " flight class, one of the FlightClass values; null when not set. The trip summary reports an error for a flight without a class "
    class: String
    " trip attendees who took this flight "
    attendees: [BusinessTripAttendee!]!
  }

  " a travel and subsistence (per diem, meals, local transport) expense of a business trip. Shared fields are described on BusinessTripExpense "
  type BusinessTripTravelAndSubsistenceExpense implements BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean

    " free-text kind of expense (Hebrew: סוג ההוצאה) "
    expenseType: String
  }

  " a business trip expense that fits no other category. Shared fields are described on BusinessTripExpense "
  type BusinessTripOtherExpense implements BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean

    " whether the expense is tax deductible (Hebrew: הוצאה מוכרת). Always null on read: the stored flag is not returned, and the trip summary counts every other expense as fully deductible "
    deductibleExpense: Boolean
    " free-text details of the expense (Hebrew: פירוט) "
    description: String
  }

  " a car rental or fuel expense of a business trip. Shared fields are described on BusinessTripExpense "
  type BusinessTripCarRentalExpense implements BusinessTripExpense {
    id: UUID!
    businessTrip: BusinessTrip!
    " the entered payment date for an employee-paid expense, otherwise the earliest event date of the matched transactions "
    date: TimelessDate
    " the entered value date for an employee-paid expense, otherwise the earliest debit date of the matched transactions "
    valueDate: TimelessDate
    " expense total converted to the business's default fiat conversion currency (USD unless configured otherwise); negative for money spent. Null when it cannot be determined "
    amount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean

    " number of rental days. The rental days of the non-fuel expenses set the car rental deductible ceiling in the trip summary "
    days: Int!
    " true for a fuel expense rather than the rental itself; its days do not count towards the ceiling "
    isFuelExpense: Boolean!
  }

  " how many nights one attendee stayed under an accommodation expense "
  type BusinessTripAttendeeStay {
    " same as the attendee's id "
    id: UUID!
    attendee: BusinessTripAttendee!
    nightsCount: Int!
  }

  extend type Mutation {
    " Create a new expense of the given category on a business trip from a bank or card transaction: the transaction, or the given part of its amount, is matched to the new expense. Returns the new expense's id. Set the category details (flight class, nights, attendees) afterwards with the matching updateBusinessTrip...Expense mutation. To add a transaction to an expense that already exists, use categorizeIntoExistingBusinessTripExpense. "
    categorizeBusinessTripExpense(fields: CategorizeBusinessTripExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Match another bank or card transaction, or part of its amount, to an existing business trip expense, for an expense paid in several transactions. Returns the expense's id. Fails when the expense does not exist. "
    categorizeIntoExistingBusinessTripExpense(
      fields: CategorizeIntoExistingBusinessTripExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Remove one transaction from a business trip expense (uncategorize it), so it is listed in the trip's uncategorizedTransactions again; returns true. The expense keeps its category details and its other transactions. When that was its last transaction and no employee paid it, the expense is deleted too. Fails when the transaction is not matched to the expense. "
    uncategorizePartialBusinessTripExpense(
      businessTripExpenseId: UUID!
      " the matched transaction to remove from the expense "
      transactionId: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Update a flight expense of a business trip; returns its id. Fails when the id is not a flight expense. Omitted fields keep their values, the amount is never changed, and attendeeIds replaces the whole attendee list. date, valueDate, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them (or amount) for an expense backed by transactions fails. "
    updateBusinessTripFlightsExpense(fields: UpdateBusinessTripFlightsExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Update an accommodation expense of a business trip; returns its id. Fails when the id is not an accommodation expense. attendeesStay is required and replaces the whole list of stays on every call; other omitted fields keep their values and the amount is never changed. date, valueDate, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them (or amount) for an expense backed by transactions fails. "
    updateBusinessTripAccommodationsExpense(
      fields: UpdateBusinessTripAccommodationsExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Update an 'other' expense of a business trip; returns its id. Fails when the id is not an 'other' expense. Omitted fields keep their values and the amount is never changed. date, valueDate, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them (or amount) for an expense backed by transactions fails. "
    updateBusinessTripOtherExpense(fields: UpdateBusinessTripOtherExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Update a travel and subsistence expense of a business trip; returns its id. Fails when the id is not a travel and subsistence expense. Omitted fields keep their values and the amount is never changed. date, valueDate, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them (or amount) for an expense backed by transactions fails. "
    updateBusinessTripTravelAndSubsistenceExpense(
      fields: UpdateBusinessTripTravelAndSubsistenceExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Update a car rental expense of a business trip; returns its id. Fails when the id is not a car rental expense. Omitted fields keep their values and the amount is never changed. date, valueDate, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them (or amount) for an expense backed by transactions fails. "
    updateBusinessTripCarRentalExpense(fields: UpdateBusinessTripCarRentalExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Delete a business trip expense with its category details, transaction matches and employee payment, all together or not at all; returns true. Its transactions are listed in the trip's uncategorizedTransactions again. To move an expense to another category, delete it and categorize its transactions again with categorizeBusinessTripExpense. The charge generated for an employee payment (by an addBusinessTrip...Expense mutation) stays in place. "
    deleteBusinessTripExpense(businessTripExpenseId: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)

    " Add a flight expense that an employee paid out of pocket (no bank or card transaction) to a business trip; returns the new expense's id. It also creates a new charge for the employee payment, linked to the trip, with the business trip tax category of the admin context (fails when that is not set). The charge's ledger needs date, amount, currency and employeeBusinessId. For an expense paid from a bank account or card, use categorizeBusinessTripExpense. "
    addBusinessTripFlightsExpense(fields: AddBusinessTripFlightsExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Add an accommodation expense that an employee paid out of pocket (no bank or card transaction) to a business trip; returns the new expense's id. It also creates a new charge for the employee payment, linked to the trip, with the business trip tax category of the admin context (fails when that is not set). The charge's ledger needs date, amount, currency and employeeBusinessId. For an expense paid from a bank account or card, use categorizeBusinessTripExpense. "
    addBusinessTripAccommodationsExpense(fields: AddBusinessTripAccommodationsExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Add an 'other' expense that an employee paid out of pocket (no bank or card transaction) to a business trip; returns the new expense's id. It also creates a new charge for the employee payment, linked to the trip, with the business trip tax category of the admin context (fails when that is not set). The charge's ledger needs date, amount, currency and employeeBusinessId. For an expense paid from a bank account or card, use categorizeBusinessTripExpense. "
    addBusinessTripOtherExpense(fields: AddBusinessTripOtherExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Add a travel and subsistence expense that an employee paid out of pocket (no bank or card transaction) to a business trip; returns the new expense's id. It also creates a new charge for the employee payment (described by expenseType, linked to the trip, and tagged with the admin context's business trip tag when one is set) and generates that charge's ledger records. Fails when date or valueDate is before the ledger lock date, or when the admin context has no business trip tax category. "
    addBusinessTripTravelAndSubsistenceExpense(
      fields: AddBusinessTripTravelAndSubsistenceExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " For every trip attendee whose employee record says controlling shareholder, add an employee-paid travel and subsistence expense for the unused part of the trip's deductible travel and subsistence ceiling, in USD, dated on the trip's end date, each with its own charge and ledger records (as addBusinessTripTravelAndSubsistenceExpense does). Returns the ids of the expenses created: an empty list when no attendee qualifies or nothing is left under the ceiling. Fails when the trip has no attendees or no end date, or ends before the ledger lock date. "
    creditShareholdersBusinessTripTravelAndSubsistence(businessTripId: UUID!): [UUID!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Add a car rental or fuel expense that an employee paid out of pocket (no bank or card transaction) to a business trip; returns the new expense's id. It also creates a new charge for the employee payment, linked to the trip, with the business trip tax category of the admin context (fails when that is not set). The charge's ledger needs date, amount, currency and employeeBusinessId. For an expense paid from a bank account or card, use categorizeBusinessTripExpense. "
    addBusinessTripCarRentalExpense(fields: AddBusinessTripCarRentalExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " the input for categorizing a bank or card transaction as a new business trip expense "
  input CategorizeBusinessTripExpenseInput {
    " the trip that gets the new expense "
    businessTripId: UUID!
    " the bank or card transaction that paid for the expense "
    transactionId: UUID!
    " category of the new expense; nullable in the schema but required: the mutation fails without it "
    category: BusinessTripExpenseCategories
    " part of the transaction to attribute to this expense, in the transaction's currency and with its sign (negative for money out). Omitted or 0 means the whole transaction amount "
    amount: Float
  }

  " category of a business trip expense "
  enum BusinessTripExpenseCategories {
    ACCOMMODATION
    FLIGHT
    TRAVEL_AND_SUBSISTENCE
    CAR_RENTAL
    OTHER
  }

  " the input for categorizing into an existing business trip expense "
  input CategorizeIntoExistingBusinessTripExpenseInput {
    " the existing expense to add the transaction to "
    businessTripExpenseId: UUID!
    " the bank or card transaction to match to the expense "
    transactionId: UUID!
    " part of the transaction to attribute to the expense, in the transaction's currency and with its sign (negative for money out). There is no default: without it the transaction keeps showing as uncategorized, so pass the whole transaction amount to attribute all of it "
    amount: Float
  }

  " the input for updating a business trip flights expense "
  input UpdateBusinessTripFlightsExpenseInput {
    " id of the flight expense to update "
    id: UUID!
    " the trip the expense belongs to; a different trip id moves the expense to that trip "
    businessTripId: UUID!

    " payment date (YYYY-MM-DD); employee-paid expenses only "
    date: TimelessDate
    " value date (YYYY-MM-DD); employee-paid expenses only "
    valueDate: TimelessDate
    " not applied: the amount of an existing expense cannot be changed by this mutation "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " ordered stops of the flight, origin first; replaces the stored path "
    path: [String!]
    flightClass: FlightClass
    " ids of the trip attendees who took the flight; replaces the whole list. An empty list on its own is ignored "
    attendeeIds: [UUID!]
  }

  " flight class of a flight expense. The trip summary counts ECONOMY, PREMIUM_ECONOMY and BUSINESS flights as fully deductible "
  enum FlightClass {
    ECONOMY
    PREMIUM_ECONOMY
    BUSINESS
    " deductibility is not implemented for first class: the trip summary reports an error for such a flight and leaves it out of the totals "
    FIRST_CLASS
  }

  " the input for updating a business trip accommodation expense "
  input UpdateBusinessTripAccommodationsExpenseInput {
    " id of the accommodation expense to update "
    id: UUID!
    " the trip the expense belongs to; a different trip id moves the expense to that trip "
    businessTripId: UUID!

    " payment date (YYYY-MM-DD); employee-paid expenses only "
    date: TimelessDate
    " value date (YYYY-MM-DD); employee-paid expenses only "
    valueDate: TimelessDate
    " not applied: the amount of an existing expense cannot be changed by this mutation "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " country of the accommodation, as a 3-letter country code "
    country: CountryCode
    " total nights this expense paid for "
    nightsCount: Int
    " nights per attendee; replaces the whole list on every call, so pass every stay that should remain. The trip summary needs the nights to add up to nightsCount "
    attendeesStay: [BusinessTripAttendeeStayInput!]!
  }

  " the input for updating a business trip other expense "
  input UpdateBusinessTripOtherExpenseInput {
    " id of the other expense to update "
    id: UUID!
    " the trip the expense belongs to; a different trip id moves the expense to that trip "
    businessTripId: UUID!

    " payment date (YYYY-MM-DD); employee-paid expenses only "
    date: TimelessDate
    " value date (YYYY-MM-DD); employee-paid expenses only "
    valueDate: TimelessDate
    " not applied: the amount of an existing expense cannot be changed by this mutation "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " free-text details of the expense "
    description: String
    " whether the expense is tax deductible. Stored, but not returned by BusinessTripOtherExpense.deductibleExpense and not used by the trip summary "
    deductibleExpense: Boolean
  }

  " the input for updating a business trip T&S expense "
  input UpdateBusinessTripTravelAndSubsistenceExpenseInput {
    " id of the travel and subsistence expense to update "
    id: UUID!
    " the trip the expense belongs to; a different trip id moves the expense to that trip "
    businessTripId: UUID!

    " payment date (YYYY-MM-DD); employee-paid expenses only "
    date: TimelessDate
    " value date (YYYY-MM-DD); employee-paid expenses only "
    valueDate: TimelessDate
    " not applied: the amount of an existing expense cannot be changed by this mutation "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " free-text kind of expense "
    expenseType: String
  }

  " the input for updating a business trip car rental expense "
  input UpdateBusinessTripCarRentalExpenseInput {
    " id of the car rental expense to update "
    id: UUID!
    " the trip the expense belongs to; a different trip id moves the expense to that trip "
    businessTripId: UUID!

    " payment date (YYYY-MM-DD); employee-paid expenses only "
    date: TimelessDate
    " value date (YYYY-MM-DD); employee-paid expenses only "
    valueDate: TimelessDate
    " not applied: the amount of an existing expense cannot be changed by this mutation "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " number of rental days "
    days: Int
    " true for a fuel expense rather than the rental itself "
    isFuelExpense: Boolean
  }

  " the input for adding a new business trip flights expense "
  input AddBusinessTripFlightsExpenseInput {
    businessTripId: UUID!

    " day the employee paid (YYYY-MM-DD); it dates the ledger record "
    date: TimelessDate
    " value date of the payment (YYYY-MM-DD) "
    valueDate: TimelessDate
    " amount the employee paid, as a positive number in the given currency; the expense reads it back negative, as money spent "
    amount: Float
    " currency of amount "
    currency: Currency
    " business id of the employee who paid and is owed the money "
    employeeBusinessId: UUID

    " ordered stops of the flight, origin first (free text) "
    path: [String!]
    flightClass: FlightClass
    " ids of the trip attendees who took the flight "
    attendeeIds: [UUID!]
  }

  " the input for adding a new business trip accommodation expense "
  input AddBusinessTripAccommodationsExpenseInput {
    businessTripId: UUID!

    " day the employee paid (YYYY-MM-DD); it dates the ledger record "
    date: TimelessDate
    " value date of the payment (YYYY-MM-DD) "
    valueDate: TimelessDate
    " amount the employee paid, as a positive number in the given currency; the expense reads it back negative, as money spent "
    amount: Float
    " currency of amount "
    currency: Currency
    " business id of the employee who paid and is owed the money "
    employeeBusinessId: UUID

    " country of the accommodation, as a 3-letter country code "
    country: CountryCode
    " total nights this expense paid for "
    nightsCount: Int
    " nights per attendee; the trip summary needs the nights to add up to nightsCount "
    attendeesStay: [BusinessTripAttendeeStayInput!]
  }

  " the input for adding a new business trip other expense "
  input AddBusinessTripOtherExpenseInput {
    businessTripId: UUID!

    " day the employee paid (YYYY-MM-DD); it dates the ledger record "
    date: TimelessDate
    " value date of the payment (YYYY-MM-DD) "
    valueDate: TimelessDate
    " amount the employee paid, as a positive number in the given currency; the expense reads it back negative, as money spent "
    amount: Float
    " currency of amount "
    currency: Currency
    " business id of the employee who paid and is owed the money "
    employeeBusinessId: UUID

    " free-text details of the expense "
    description: String
    " whether the expense is tax deductible. Stored, but not returned by BusinessTripOtherExpense.deductibleExpense and not used by the trip summary "
    deductibleExpense: Boolean
  }

  " the input for adding a new business trip T&S expense "
  input AddBusinessTripTravelAndSubsistenceExpenseInput {
    businessTripId: UUID!

    " day the employee paid (YYYY-MM-DD); it dates the ledger record and must not be before the ledger lock date "
    date: TimelessDate
    " value date of the payment (YYYY-MM-DD); must not be before the ledger lock date "
    valueDate: TimelessDate
    " amount the employee paid, as a positive number in the given currency; the expense reads it back negative, as money spent "
    amount: Float
    " currency of amount "
    currency: Currency
    " business id of the employee who paid and is owed the money "
    employeeBusinessId: UUID

    " free-text kind of expense; also becomes the description of the charge that is created "
    expenseType: String
  }

  " the input for adding a new business trip car rental expense "
  input AddBusinessTripCarRentalExpenseInput {
    businessTripId: UUID!

    " day the employee paid (YYYY-MM-DD); it dates the ledger record "
    date: TimelessDate
    " value date of the payment (YYYY-MM-DD) "
    valueDate: TimelessDate
    " amount the employee paid, as a positive number in the given currency; the expense reads it back negative, as money spent "
    amount: Float
    " currency of amount "
    currency: Currency
    " business id of the employee who paid and is owed the money "
    employeeBusinessId: UUID

    " number of rental days; 0 when omitted "
    days: Int
    " true for a fuel expense rather than the rental itself; false when omitted "
    isFuelExpense: Boolean
  }

  " the input for attendee accommodation stay info "
  input BusinessTripAttendeeStayInput {
    " business id of a trip attendee "
    attendeeId: UUID!
    " nights this attendee stayed under the accommodation expense "
    nightsCount: Int!
  }
`;
