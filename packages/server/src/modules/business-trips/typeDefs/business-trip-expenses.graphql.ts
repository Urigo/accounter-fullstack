import { gql } from 'graphql-modules';

export default gql`
  " a trip expense that the company paid and that is booked outside Accounter "
  type BusinessTripCompanyCost {
    " who was paid "
    supplier: String
    " the number of the bill or the journal entry in the books "
    reference: String
  }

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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses (the charge generated for the employee payment is not listed) "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee (Hebrew: שולם על ידי העובד) "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!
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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!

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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!

    " ordered stops of the flight, origin first (free text) "
    path: [String!]
    " flight class, one of the FlightClass values; null when not set. The trip summary reports an error for a flight without a class "
    class: String
    " trip attendees who took this flight "
    attendees: [BusinessTripAttendee!]!
    " first class flights: what the same passengers would have paid in business class on the same flight, in USD. A first class ticket is deductible up to that price "
    businessClassPriceUsd: Float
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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!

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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!

    " whether the expense is tax deductible (Hebrew: הוצאה מוכרת); null when nobody said. The trip summary does not use it: it counts every other expense as fully deductible "
    deductibleExpense: Boolean
    " free-text details of the expense (Hebrew: פירוט) "
    description: String
    " for the school of a traveller's children (Hebrew: חינוך ילדים): the months it pays for, counted per child, so two children for five months are 10. When the traveller stays abroad for more than 10 months in a row, the trip summary recognises it up to a monthly ceiling per child; on a shorter stay it recognises none of it. Null for every other expense "
    educationChildMonths: Int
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
    " the amount in the currency it was paid in, as a positive number; null when it was paid by transactions in several currencies "
    paidAmount: FinancialAmount
    " the employee who paid out of pocket, when one is recorded "
    employee: FinancialEntity
    " bank and card transactions matched to this expense; null when there are none "
    transactions: [Transaction!]
    " charges of the matched transactions; null when there are none, which includes employee-paid expenses "
    charges: [Charge!]
    " true when no bank or card transaction is matched to the expense: it was entered manually as paid by an employee "
    payedByEmployee: Boolean
    " where the cost was booked, for an expense the company paid outside Accounter, such as a supplier's bill in NetSuite; null for the others "
    companyCost: BusinessTripCompanyCost
    " true when it was booked from an approved expense of an employee (Query.employeeExpenses). Its date, amount, currency, employee and trip then come from there, and cannot be changed here "
    isFromEmployeeExpense: Boolean!
    " false when it was booked from an expense that was entered in Accounter: the type that was approved there decides its category. Then moveBusinessTripExpense refuses it "
    canChangeCategory: Boolean!
    " how the expense is split between the travellers, for the cost of the trip per person "
    shares: [BusinessTripExpenseShare!]!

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
    " Update a flight expense of a business trip; returns its id. Fails when the id is not a flight expense. Omitted fields keep their values, and attendeeIds replaces the whole attendee list. date, valueDate, amount, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them for an expense backed by transactions fails, and so does changing one of them when isFromEmployeeExpense is true. "
    updateBusinessTripFlightsExpense(fields: UpdateBusinessTripFlightsExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Update an accommodation expense of a business trip; returns its id. Fails when the id is not an accommodation expense. attendeesStay is required and replaces the whole list of stays on every call; other omitted fields keep their values. date, valueDate, amount, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them for an expense backed by transactions fails, and so does changing one of them when isFromEmployeeExpense is true. "
    updateBusinessTripAccommodationsExpense(
      fields: UpdateBusinessTripAccommodationsExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Update an 'other' expense of a business trip; returns its id. Fails when the id is not an 'other' expense. Omitted fields keep their values. date, valueDate, amount, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them for an expense backed by transactions fails, and so does changing one of them when isFromEmployeeExpense is true. "
    updateBusinessTripOtherExpense(fields: UpdateBusinessTripOtherExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Update a travel and subsistence expense of a business trip; returns its id. Fails when the id is not a travel and subsistence expense. Omitted fields keep their values. date, valueDate, amount, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them for an expense backed by transactions fails, and so does changing one of them when isFromEmployeeExpense is true. "
    updateBusinessTripTravelAndSubsistenceExpense(
      fields: UpdateBusinessTripTravelAndSubsistenceExpenseInput!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Update a car rental expense of a business trip; returns its id. Fails when the id is not a car rental expense. Omitted fields keep their values. date, valueDate, amount, currency and employeeBusinessId exist only on an employee-paid expense: passing any of them for an expense backed by transactions fails, and so does changing one of them when isFromEmployeeExpense is true. "
    updateBusinessTripCarRentalExpense(fields: UpdateBusinessTripCarRentalExpenseInput!): UUID!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Move a business trip expense to another category, such as a rented car that is listed as a daily cost; returns its id. The category decides which tax ceiling the expense counts against. The date, amount, payer, charges, matched transactions and entered shares stay. What only the new category knows (nights, flight class, rental days) is read from the words of the expense as far as they tell it: complete it with the matching updateBusinessTrip...Expense mutation. An expense that came from NetSuite also gets a type of the new category. Fails when canChangeCategory is false. "
    moveBusinessTripExpense(
      businessTripExpenseId: UUID!
      category: BusinessTripExpenseCategories!
    ): UUID! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Delete a business trip expense with its category details, transaction matches and employee payment, all together or not at all; returns true. Its transactions are listed in the trip's uncategorizedTransactions again. To move an expense to another category, use moveBusinessTripExpense. The charge generated for an employee payment (by an addBusinessTrip...Expense mutation) stays in place. Fails when isFromEmployeeExpense is true: undoEmployeeExpenseApproval removes that one. "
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
    " amount the employee paid, as a positive number in the given currency; employee-paid expenses only. Regenerate the ledger of the charge after changing it "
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
    " first class flights: what the same passengers would have paid in business class on the same flight, in USD "
    businessClassPriceUsd: Float
  }

  " flight class of a flight expense. The trip summary counts ECONOMY, PREMIUM_ECONOMY and BUSINESS flights as fully deductible "
  enum FlightClass {
    ECONOMY
    PREMIUM_ECONOMY
    BUSINESS
    " deductible up to the price of a business class ticket on the same flight: set businessClassPriceUsd, or the trip summary reports an error for the flight and leaves it out of the totals "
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
    " amount the employee paid, as a positive number in the given currency; employee-paid expenses only. Regenerate the ledger of the charge after changing it "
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
    " amount the employee paid, as a positive number in the given currency; employee-paid expenses only. Regenerate the ledger of the charge after changing it "
    amount: Float
    " currency of the employee payment; employee-paid expenses only "
    currency: Currency
    " business id of the employee who paid; employee-paid expenses only "
    employeeBusinessId: UUID

    " free-text details of the expense "
    description: String
    " whether the expense is tax deductible. Stored, but not used by the trip summary "
    deductibleExpense: Boolean
    " only for the school of a traveller's children on a stay of more than 10 months: the months it pays for, counted per child (two children for five months are 10). Null turns it back into an ordinary expense "
    educationChildMonths: Int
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
    " amount the employee paid, as a positive number in the given currency; employee-paid expenses only. Regenerate the ledger of the charge after changing it "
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
    " amount the employee paid, as a positive number in the given currency; employee-paid expenses only. Regenerate the ledger of the charge after changing it "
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
    " first class flights: what the same passengers would have paid in business class on the same flight, in USD "
    businessClassPriceUsd: Float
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
    " whether the expense is tax deductible. Stored, but not used by the trip summary "
    deductibleExpense: Boolean
    " only for the school of a traveller's children on a stay of more than 10 months: the months it pays for, counted per child (two children for five months are 10) "
    educationChildMonths: Int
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
