import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The year-end closing charges (FINANCIAL charges) of one business: exchange revaluation, tax expenses, depreciation, recovery reserve, vacation reserve, bank deposits revaluation and securities fair value. Each slot holds the charge registered for that kind and period, which the generate...Charge mutations and assignYearEndFinancialCharge do; a charge's ledger and dates do not count, and a slot holds one charge at most. A slot is null when no charge is registered for it, or when its tax category is not set in the admin context. unassignedCharges lists, for every slot, the charges that look like its charge (created with its tax category, their description naming the period) but fill no slot: for an empty slot, assign one with assignYearEndFinancialCharge rather than generating another; for a filled slot they are duplicates that book the period again, and should be deleted. Create a missing one with the matching generate...Charge mutation. "
    annualFinancialCharges(
      " The business. Omitted: the request's primary business "
      ownerId: UUID
      " A date the charges cover. Pass the year end (YYYY-12-31), the date year-end charges are booked on "
      year: TimelessDate!
    ): FinancialChargesGenerationResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }
  extend type Mutation {
    " Creates the exchange revaluation charge: a FINANCIAL charge, tagged financial, whose ledger revalues the business's foreign-currency accounts as of the given date, and every tax category marked revalueAtYearEnd in each foreign currency it holds. Its ledger records are generated and stored. Refused when the date is on or before the ledger lock. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS (and the existing charge's id in extensions.chargeId) when the business already has a revaluation charge for the same date, or has charges that look like one waiting to be assigned (extensions.unassigned, their ids in extensions.chargeIds; see assignYearEndFinancialCharge); nothing is created then. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Until the period has ended, what is only known at its end is not missing: the latest known value is used and the charge is an estimate (yearEndSlot.estimate), to be regenerated once the period ends. The new charge is registered for its slot, as annualFinancialCharges reads it. The date is kept in the generated description and read from it whenever the ledger is regenerated, so do not edit that description. When generating the ledger fails, the charge is still created and returned: select yearEndSlot { status generatedWithErrors failureReasons } on the result, which then reads FAILED with the reasons; generatedWithErrors tells a ledger that was stored but is incomplete from one that was not generated at all. "
    generateRevaluationCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Revaluation date, normally the year end "
      date: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the bank deposits revaluation charge: a FINANCIAL charge, tagged financial, whose ledger revalues the business's foreign-currency bank deposits to the December 31 exchange rate of the date's year. Its ledger records are generated and stored. Needs the bank deposit interest income tax category in the admin context. Refused when the date is on or before the ledger lock. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateBankDepositsRevaluationCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " A date in the year to revalue; only its year is used for the ledger "
      date: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year's tax expenses charge: a FINANCIAL charge, tagged financial, on the tax expenses tax category, with its ledger records generated and stored. Refused when the given date is before the ledger lock date. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateTaxExpensesCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      year: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year's depreciation charge: a FINANCIAL charge, tagged financial, whose ledger books the year's depreciation expenses, dated December 31. Its ledger records are generated and stored. Needs the accumulated depreciation tax category in the admin context. Refused when the given date is before the ledger lock date. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateDepreciationCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      year: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year's recovery reserve charge (employees' recovery pay provision): a FINANCIAL charge, tagged financial, with its ledger records generated and stored, dated December 31. Needs the recovery reserve tax category in the admin context. Refused when the given date is before the ledger lock date. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateRecoveryReserveCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      year: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year's vacation reserve charge (employees' unused vacation provision): a FINANCIAL charge, tagged financial, with its ledger records generated and stored, dated December 31. Needs the vacation reserve tax category in the admin context. Refused when the given date is before the ledger lock date. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateVacationReserveCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      year: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year's securities fair value charge: a FINANCIAL charge, tagged financial, on the fair value adjustment securities tax category. Its ledger measures each Marketable (tradable) security the business holds on December 31 at its year-end price against its FIFO cost, booking the unrealized gain or loss, and reverses every entry on January 1 of the next year, so the revaluation shows in the year's annual reports without changing later calculations. The year-end price is the one set on the year-end prices screen (setSecuritiesYearEndPrices), else the bank's market price on or before December 31, else the market-data provider's (EODHD's) close of the last trading day on or before December 31. Long-term investments are not revalued. Refused unless the fair value adjustment, gain and loss securities tax categories are set in the admin context, and when the given date is before the ledger lock date. Refused with extensions.code FINANCIAL_CHARGE_ALREADY_EXISTS when the business already has this charge for the year. Refused with extensions.code YEAR_END_INPUTS_MISSING, creating nothing, when data the entry is computed from is missing: the message names each, and annualFinancialCharges.slots.inputs lists them before you generate. Same caveats as generateRevaluationCharge: the year is read from the generated description, and when generating the ledger fails or reports errors the charge is still created, with yearEndSlot.status FAILED. "
    generateSecuritiesFairValueCharge(
      " The business to create the charge for; the caller must be allowed to write to it "
      ownerId: UUID!
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      year: TimelessDate!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Registers an existing charge as a business's year-end financial charge of a kind and period, for a slot that has none: a charge from before charges were registered, or the one to keep of several (annualFinancialCharges lists them in unassignedCharges). The charge must be a FINANCIAL charge created with the kind's tax category, and its description must name the period, since its ledger is generated from both. Refused when the slot already has a charge, or when the charge fills another slot. Changes no ledger. "
    assignYearEndFinancialCharge(
      " The charge to register; the caller must be allowed to write to its business "
      chargeId: UUID!
      " The slot "
      kind: YearEndFinancialChargeKind!
      " The period: the revaluation date for REVALUATION, any date in the year for every other kind "
      date: TimelessDate!
    ): FinancialCharge! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Creates a manual journal entry: a FINANCIAL charge on the request's primary business, tagged financial, with each balance record inserted as a misc expense of the charge and its ledger generated from them and stored. Needs a default tax category in the admin context and at least one record. Refused when the earliest invoice or value date of the records is on or before the ledger lock. Not one transaction: a failure part way leaves the charge and the records inserted so far. "
    generateBalanceCharge(
      " User description of the new charge "
      description: String!
      " The entries to book, one ledger record each; chargeId is not needed in them "
      balanceRecords: [InsertMiscExpenseInput!]!
    ): FinancialCharge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates the year-end FINANCIAL charges a business is missing for the year of the date, as the single generate...Charge mutations do: revaluation (dated December 31), bank deposits revaluation, depreciation, recovery reserve, vacation reserve, securities fair value and, last, tax expenses. A slot that has a charge, or charges waiting to be assigned to it, is skipped, and so is a kind whose tax categories are not set in the admin context. A kind whose required inputs are missing (slots.inputs) is skipped too, and then so are the tax expenses, which are computed from the profit after it; select slots { kind inputs { issue } } on the result to see why. Returns every charge of the year, existing and new. Each charge is committed on its own, so a failure part way keeps the charges created before it. "
    generateFinancialCharges(
      " Any date in the year, normally its end (YYYY-12-31); only the year is used "
      date: TimelessDate!
      " The business to create the charges for; the caller must be allowed to write to it "
      ownerId: UUID!
    ): FinancialChargesGenerationResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A FINANCIAL charge: a year-end or manual accounting entry with no bank transactions (revaluation, tax expenses, depreciation, reserves, manual balance entry). Its vat and totalAmount are always null, and its event and debit dates are the invoice and value dates of its ledger records. Fields are described on the Charge interface "
  type FinancialCharge implements Node & Charge {
    id: ID!
    ownerId: UUID!
    " always FINANCIAL. Only this charge type has the field; for other charges read __typename "
    type: ChargeType!
    vat: FinancialAmount
    withholdingTax: FinancialAmount
    totalAmount: FinancialAmount
    property: Boolean
    decreasedVAT: Boolean
    isInvoicePaymentDifferentCurrency: Boolean
    userDescription: String
    minEventDate: TimelessDate
    minDebitDate: TimelessDate
    minDocumentsDate: TimelessDate
    maxEventDate: TimelessDate
    maxDebitDate: TimelessDate
    maxDocumentsDate: TimelessDate
    metadata: ChargeMetadata
    yearsOfRelevance: [YearOfRelevance!]
    priorPeriodYear: Int
    optionalVAT: Boolean
    optionalDocuments: Boolean
    " The year-end slot this charge fills (exchange revaluation, tax expenses, depreciation and so on, see annualFinancialCharges), with the status of its ledger; null for a FINANCIAL charge that fills none, such as a manual balance charge. After a generate...Charge mutation, select yearEndSlot { status generatedWithErrors failureReasons } to learn whether the new charge's ledger was generated, and whether in full. The slot's status is costly: it generates the charge's ledger "
    yearEndSlot: YearEndFinancialChargeSlot
  }

  " The year-end FINANCIAL charges of a business, one slot per kind. A slot is null when that charge does not exist. Returned by annualFinancialCharges "
  type FinancialChargesGenerationResult {
    " synthetic id built from the requested date; not a charge id "
    id: ID!
    " exchange revaluation of foreign-currency accounts and of the tax categories marked revalueAtYearEnd; create with generateRevaluationCharge "
    revaluationCharge: FinancialCharge
    " tax expenses of the year; create with generateTaxExpensesCharge "
    taxExpensesCharge: FinancialCharge
    " depreciation expenses of the year; create with generateDepreciationCharge "
    depreciationCharge: FinancialCharge
    " recovery reserve of the year; create with generateRecoveryReserveCharge "
    recoveryReserveCharge: FinancialCharge
    " vacation reserve of the year; create with generateVacationReserveCharge "
    vacationReserveCharge: FinancialCharge
    " revaluation of foreign-currency bank deposits; create with generateBankDepositsRevaluationCharge "
    bankDepositsRevaluationCharge: FinancialCharge
    " year-end fair value revaluation of Marketable securities, reversed on January 1; create with generateSecuritiesFairValueCharge "
    securitiesFairValueCharge: FinancialCharge
    " whether the year needs a securities fair value charge: the business has set its fair value adjustment securities tax category "
    securitiesFairValueChargeRequired: Boolean!
    " Whether the booked securities fair value charge is out of date: its stored ledger against what generating it now would book from the current holdings, executions and 31/12 prices. Also lists the holdings that still have no 31/12 price. Null when there is no securities fair value charge. Costly: it measures every holding, so select it only when needed "
    securitiesFairValueChargeStatus: SecuritiesFairValueChargeStatus
    " The slots that have charges which look like their charge but fill no slot, each with those charges: from before charges were registered, or made by hand. When the slot is empty, assign the one to keep with assignYearEndFinancialCharge; when it has its charge, they are duplicates that book the period again: delete them. The year is not done while any is listed "
    unassignedCharges: [UnassignedYearEndFinancialCharges!]!
    " Every slot of the period with the status of its charge's ledger: whether the year-end charge is done, out of date (stale), failed or missing. Use it to tell whether the year-end charges of a year are really finished: a charge that exists is not done while its stored ledger differs from what generating it now would book. One entry per kind, in a fixed order, also for a kind the business has not set up (it reads MISSING). Costly when status, failureReasons or the record counts are selected: each slot with a charge generates that charge's ledger, the securities fair value one measuring every holding "
    slots(
      " Only these kinds; omitted: all seven. Leave out SECURITIES_FAIR_VALUE to skip its slower check "
      kinds: [YearEndFinancialChargeKind!]
    ): [YearEndFinancialChargeSlot!]!
  }

  " One year-end slot of a business (a kind of FINANCIAL charge and its period) and where its charge stands, judged by the charge's ledger and not by the charge merely existing "
  type YearEndFinancialChargeSlot {
    " synthetic id built from the business, the kind and the period; not a charge id "
    id: ID!
    " the kind of year-end charge "
    kind: YearEndFinancialChargeKind!
    " the slot's period: the revaluation date for REVALUATION, December 31 of the year for every other kind "
    period: TimelessDate!
    " the charge registered for the slot; null when there is none (status MISSING) "
    charge: FinancialCharge
    " whether the year's annual audit needs this charge: always for REVALUATION and TAX_EXPENSES, for SECURITIES_FAIR_VALUE once the fair value adjustment securities tax category is set, never for the others. An optional slot's charge still has to be DONE once it exists "
    required: Boolean!
    " where the slot stands, see YearEndFinancialChargeStatus. Costly for a slot with a charge: it generates the charge's ledger. Writes nothing "
    status: YearEndFinancialChargeStatus!
    " whether the ledger lock covers the slot: its period is on or before the lock date, or its charge reaches into the locked period. A missing charge of a locked slot cannot be generated. A STALE locked slot differs from the locked ledger: its frozen records never change, and regenerateLedgerRecords would post the difference as reversals and new records dated the day after the lock date, in the open year. Do not regenerate it as a routine fix: tell the user, who decides between leaving the closed year as reported, reopening it (unlockLedger) or posting the correction "
    locked: Boolean!
    " FAILED only, one sentence each: why generating the ledger failed, or, when generatedWithErrors is true, what the generated ledger leaves out. Empty for every other status "
    failureReasons: [String!]!
    " true until the period has ended (its last day included): the charge generated now is an estimate for a simulation, not the year's final entry. What is only known at the period's end is taken at its latest known value; inputs lists each such value (state ESTIMATED) and its date, and the description of every ledger record the charge computes starts with '(estimate)'. A DONE slot with an estimate is not finished: once the period ends it turns STALE, and it is regenerated from the real figures "
    estimate: Boolean!
    " FAILED only: true when the generation produced a ledger and also reported errors (failureReasons), as when a tax category is not set or one deposit or security cannot be computed. A generate...Charge mutation and regenerateLedgerRecords do store that ledger, so the charge has records, but it is incomplete: fix what the reasons name and regenerate. False when nothing was generated at all "
    generatedWithErrors: Boolean!
    " true for a locked slot that is DONE although its stored ledger differs from a fresh generation: no account would move by a whole unit of the local currency, as with a ledger stored before a calculation moved to whole shekels. Nothing needs to be done about it. Never true for a slot the lock does not cover: there a rounding difference is STALE and is fixed by regenerateLedgerRecords "
    differsByRoundingOnly: Boolean!
    " STALE only: how many stored records a fresh generation no longer produces, which regenerateLedgerRecords would delete (or, when frozen by the lock, reverse) "
    surplusRecordsCount: Int!
    " STALE only: how many records a fresh generation produces that are not stored, which regenerateLedgerRecords would add. For a locked slot they include the reversals of frozen records "
    missingRecordsCount: Int!
    " What the entry is computed from that someone has to have entered: the year-end price of each security, the December vacation balance of each employee, the exchange rate of each currency and so on, each present, missing, or estimated while the period has not ended. Creating the charge is refused while a required one is missing; an estimated one is not refused. A charge that exists can still be regenerated, from what there is: it is incomplete until the missing one is entered and it is regenerated. Empty for a kind whose tax categories are not set. Does not depend on the charge: a slot that is DONE can have a missing input, when it was created before the input was checked. Costly for SECURITIES_FAIR_VALUE, which values every holding. Writes nothing "
    inputs: [YearEndFinancialChargeInput!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Something a year-end charge is computed from, that has to be entered before it is generated "
  type YearEndFinancialChargeInput {
    " synthetic id built from the slot and the input "
    id: ID!
    " what it is, which also tells where it is entered "
    kind: YearEndFinancialChargeInputKind!
    " whether generating the charge is refused while it is missing. When false, it is only worth a check first "
    required: Boolean!
    " what it is of: the name of the security or employee, the currency, the year, or the other charge; null when it is of the whole year "
    subject: String
    " the business ID of the security or the employee it is of; null for every other kind "
    subjectId: UUID
    " whether it is there "
    state: YearEndFinancialChargeInputState!
    " what exactly is missing (MISSING), or what stands in for it and of which date (ESTIMATED), in a sentence for the user; null when PRESENT "
    issue: String
  }

  " Whether an input of a year-end charge is there "
  enum YearEndFinancialChargeInputState {
    " it is there "
    PRESENT
    " it is not there, or nothing records that it is: see issue "
    MISSING
    " it cannot be there yet, because the period has not ended: the latest known value is used in its place, and issue says of which date. Never refused. Turns MISSING once the period ends without it "
    ESTIMATED
  }

  " The kinds of input of the year-end charges "
  enum YearEndFinancialChargeInputKind {
    " a December 31 price of a Marketable security held at year end; set it with setSecuritiesYearEndPrices (required) "
    SECURITY_PRICE
    " the units held of a Marketable security and their cost, which its executions give; without them the holding is left out of the entry (not required) "
    SECURITY_COST
    " the exchange rate of a currency on the period's date, or the last one published before it; rates are loaded daily, not entered (required) "
    EXCHANGE_RATE
    " an employee's vacation balance recorded for December: on the salary record, or as an opening balance (required) "
    VACATION_BALANCE
    " the wage an employee's vacation days are valued at, checked against the December salary record (required) "
    DECEMBER_WAGE
    " an employee's salary record for December (required) "
    DECEMBER_SALARY
    " the recovery day value of a year; not required while the one of the year before stands in for a value not published yet "
    RECOVERY_DAY_VALUE
    " that the year's purchases and disposals are in the asset register. Nothing records that it was reviewed, so it always reads MISSING (not required) "
    ASSET_REGISTER
    " the business's corporate tax rate for the year (required) "
    CORPORATE_TAX_RATE
    " another year-end charge, which changes the profit the tax is computed from (not required) "
    YEAR_END_CHARGE
  }

  " Where a year-end slot stands, from its charge's stored ledger compared with a fresh generation of it "
  enum YearEndFinancialChargeStatus {
    " no charge is registered for the slot: create it with the matching generate...Charge mutation, or assign an existing one (assignYearEndFinancialCharge) "
    MISSING
    " the stored ledger is what generating the charge now produces. Also when the charge has nothing to book and its ledger is empty, and for a locked slot whose ledger differs by rounding only (see differsByRoundingOnly) "
    DONE
    " the generation succeeds but differs from the stored ledger: the data the charge is computed from changed after its ledger was stored, or the ledger was never stored. Run regenerateLedgerRecords for the charge, unless the slot is locked (see locked) "
    STALE
    " generating the ledger fails or does not balance, so nothing is stored by a generation, or it produces a ledger and reports errors, which is stored but incomplete (generatedWithErrors): see failureReasons, fix the cause, then run regenerateLedgerRecords "
    FAILED
    " not compared, so it says nothing about the ledger: the charge belongs to another business than the one the request works in, whose settings a generation needs. Read it again with only the charge's own business in scope "
    NOT_CHECKED
  }

  " The kinds of year-end FINANCIAL charge, one per slot of FinancialChargesGenerationResult "
  enum YearEndFinancialChargeKind {
    REVALUATION
    BANK_DEPOSITS_REVALUATION
    TAX_EXPENSES
    DEPRECIATION
    RECOVERY_RESERVE
    VACATION_RESERVE
    SECURITIES_FAIR_VALUE
  }

  " A year-end slot and the charges that look like its charge but fill no slot: each was created with the slot's tax category and its description names the slot's period. Candidates when the slot is empty, duplicates when it has its charge "
  type UnassignedYearEndFinancialCharges {
    " synthetic id built from the requested date and the slot; not a charge id "
    id: ID!
    " the slot "
    kind: YearEndFinancialChargeKind!
    " the charges that look like its charge, none of which fills a slot "
    charges: [FinancialCharge!]!
  }

  " Whether a booked securities fair value charge still matches the current holdings, executions and year-end prices. When it does not, regenerate the charge's ledger (regenerateLedgerRecords) unless it is locked "
  type SecuritiesFairValueChargeStatus {
    " synthetic id built from the charge's id; not a charge id "
    id: ID!
    " the securities fair value charge this is about "
    chargeId: UUID!
    " the stored ledger matches a fresh generation record for record. False means the charge is out of date "
    upToDate: Boolean!
    " true until the year has ended: the charge is booked at the latest known prices and rates, so it is an estimate "
    estimate: Boolean!
    " the year has ended, the charge is up to date, and every holding is measured (none lacks a 31/12 price or has another issue): the charge is final "
    final: Boolean!
    " securities a fresh generation would book that the stored ledger leaves out, by name: a holding added or a price entered since the charge was generated "
    addedSecurities: [String!]!
    " securities the stored ledger books that a fresh generation would not, by name: a holding removed, or its price deleted "
    removedSecurities: [String!]!
    " securities booked by both, at other amounts: a changed price, units or cost, by name "
    changedSecurities: [String!]!
    " records of no security differ, such as the charge's misc expenses "
    otherChanges: Boolean!
    " Marketable holdings on December 31 left out of the charge because they have no usable year-end price; set them on the year-end prices screen (setSecuritiesYearEndPrices) "
    missingPrices: [SecuritiesFairValueMissingPrice!]!
    " why other holdings cannot be measured (unknown cost, no currency, no exchange rate), and fair value tax categories that are not set "
    issues: [String!]!
    " the charge is on or before the ledger lock, so its ledger cannot be regenerated "
    locked: Boolean!
  }

  " A Marketable holding the securities fair value charge leaves out because it has no usable December 31 price "
  type SecuritiesFairValueMissingPrice {
    " the security's business ID "
    id: UUID!
    " the security's name, as the charge's ledger names it "
    name: String!
    " why the bank's market price cannot stand in for it "
    reason: String!
  }
`;
