import type { CodegenConfig } from '@graphql-codegen/cli';

const CLIENT_PLUCK = { globalGqlIdentifierName: [], modules: [] };

/** How the client reads the schema's scalars. */
const CLIENT_SCALARS = {
  TimelessDate: '../helpers/index.js#TimelessDateString',
  FileScalar: {
    input: 'File | Blob',
    output: 'string',
  },
  UUID: {
    input: 'string',
    output: 'string',
  },
  URL: 'URL | string',
  DateTime: {
    input: 'Date',
    output: 'Date',
  },
  BigInt: {
    input: 'bigint',
    output: 'bigint',
  },
  CountryCode: {
    input: 'string',
    output: 'string',
  },
};

const config: CodegenConfig = {
  overwrite: true,
  // The GraphQL codegen cache keys in .github/actions/setup/action.yml and
  // .github/workflows/server-tests.yml hash exactly these `schema` and `documents`
  // globs. Update them together, or edits under a new glob reuse stale generated types.
  schema: './packages/server/src/modules/*/typeDefs/*.graphql.ts',
  documents: [
    // A client document is a template marked with a /* GraphQL */ comment. The client's `graphql`
    // tags are Relay's (react-relay), compiled by the Relay compiler beside the component that
    // reads them, so they are not plucked here: no global tag names and no tag modules.
    {
      './packages/client/src/components/**/*.tsx': { pluckConfig: CLIENT_PLUCK },
      './packages/client/src/hooks/**/*.ts': { pluckConfig: CLIENT_PLUCK },
      './packages/client/src/providers/**/*.tsx': { pluckConfig: CLIENT_PLUCK },
    },
    './packages/client/**/*.graphql.ts',
    // Relay's documents and artifacts: the Relay compiler owns them (`packages/client/relay.config.json`).
    '!./packages/client/src/relay/**',
    './packages/scraper-app/src/server/graphql/mutations.ts',
    './packages/email-ingestion-gateway/src/graphql/mutations.ts',
    // The MCP server's own query: the membership lookup every request starts with. Listed so
    // it is validated against the schema. The operations its tools run are written by the
    // agent, or are the server's catalog (validated by the server's own tests).
    './packages/mcp-server/src/upstream/*.ts',
  ],
  emitLegacyCommonJSImports: false,
  generates: {
    'schema.graphql': {
      plugins: ['schema-ast'],
      config: {
        includeDirectives: true,
        commentDescriptions: false,
      },
    },
    'packages/server/src/modules/': {
      preset: 'graphql-modules',
      presetConfig: {
        baseTypesPath: '../__generated__/types.ts',
        filename: '__generated__/types.ts',
        encapsulateModuleTypes: 'namespace',
      },
      config: {
        immutableTypes: true,
        contextType: 'GraphQLModules.Context',
        optionalResolveType: true,
        addInterfaceFieldResolverTypes: true,
        scalars: {
          TimelessDate: '../shared/types#TimelessDateString',
          FileScalar: {
            input: 'File | Blob',
            output: 'string',
          },
          UUID: {
            input: 'string',
            output: 'string',
          },
          URL: 'URL | string',
          DateTime: {
            input: 'Date',
            output: 'Date',
          },
          BigInt: {
            input: 'bigint',
            output: 'bigint',
          },
          CountryCode: {
            input: 'string',
            output: '../shared/enums.js#CountryCode as CountryCodeEnum',
          },
        },
        enumValues: {
          ChargeSortByField: '../shared/enums.js#ChargeSortByField',
          Currency: '../shared/enums.js#Currency',
          DocumentType: '../shared/enums.js#DocumentType',
          MissingChargeInfo: '../shared/enums.js#MissingChargeInfo',
          TransactionDirection: '../shared/enums.js#TransactionDirection',
        },
        mappers: {
          AdminBusiness: '../modules/financial-entities/types.js#IGetAllAdminBusinessesResult',
          AdminContextInfo: '../modules/admin-context/types.js#AdminContext',
          AdminTenant: '../modules/onboarding/types.js#IListAdminTenantsResult',
          AuthorityAccount: '../modules/authority-records/types.js#AuthorityAccountRecord',
          AuthorityDifference: '../modules/authority-records/types.js#AuthorityDifferenceProto',
          AuthorityResolution: '../modules/authority-records/types.js#AuthorityResolutionProto',
          AuthoritySnapshot: '../modules/authority-records/types.js#AuthoritySnapshotRecord',
          AuthorityView: '../modules/authority-records/types.js#AuthorityViewDefinition',
          AnnualAuditOpeningBalanceCheck:
            '../modules/annual-audit/types.js#AnnualAuditOpeningBalanceCheckProto',
          AnnualAuditOpeningBalanceDifference:
            '../modules/annual-audit/types.js#AnnualAuditOpeningBalanceDifferenceProto',
          AnnualAuditSetupCheck: '../modules/annual-audit/types.js#AnnualAuditSetupCheckProto',
          AnnualAuditSetupChecks: '../modules/annual-audit/types.js#AnnualAuditSetupChecksProto',
          BalanceReport: '../modules/reports/types.js#BalanceReportProto',
          BalanceReportAccountBalance:
            '../modules/reports/types.js#BalanceReportAccountBalanceProto',
          BalanceReportBankBalanceChange:
            '../modules/reports/types.js#BalanceReportBankBalanceChangeProto',
          BalanceReportDay: '../modules/reports/types.js#BalanceReportDayProto',
          BalanceReportOwnAccountMove:
            '../modules/reports/types.js#BalanceReportOwnAccountMoveProto',
          BalanceReportOwnAccountMoves:
            '../modules/reports/types.js#BalanceReportOwnAccountMovesProto',
          BalanceReportShare: '../modules/reports/types.js#BalanceReportShareProto',
          BalanceReportTransaction:
            '../modules/reports/types.js#IGetNormalizedBalanceTransactionsResult',
          BalanceReportBankBalance: '../modules/reports/types.js#BalanceReportBankBalanceProto',
          BalanceReportPeriod: '../modules/reports/types.js#BalanceReportPeriodProto',
          BalanceReportTotals: '../modules/reports/types.js#BalanceReportTotalsProto',
          BankDeposit: '../modules/bank-deposits/types.js#IGetAllBankDepositsResult',
          BankTransferBeneficiary: '../modules/transactions/types.js#IGetSavedBeneficiariesResult',
          BankTransferOrder:
            '../modules/transactions/types.js#IGetTransferOrdersByTransactionIdsResult',
          BenefitedIntangibleAsset:
            '../modules/tax-incentives/types.js#BenefitedIntangibleAssetProto',
          BusinessDetailsFilledFromTransferOrder:
            '../modules/manual-automations/types.js#BusinessDetailsFilledFromTransferOrderProto',
          BusinessDetailsOverrideProposed:
            '../modules/manual-automations/types.js#BusinessDetailsOverrideProposedProto',
          BankDepositCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          BankFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          BankDepositFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          BankDepositMetadata: '../modules/bank-deposits/types.js#BankDepositMetadataProto',
          Business: '../modules/financial-entities/types.js#IGetBusinessesByIdsResult',
          BusinessTransaction: '../shared/types#BusinessTransactionProto',
          BusinessTransactionSum: '../shared/types#RawBusinessTransactionsSum',
          BusinessTrip: '../modules/business-trips/types.js#BusinessTripProto',
          BusinessTripAccommodationExpense:
            '../modules/business-trips/types.js#IGetBusinessTripsAccommodationsExpensesByIdsResult',
          BusinessTripAttendee:
            '../modules/business-trips/types.js#IGetBusinessTripsAttendeesByBusinessTripIdsResult',
          BusinessTripCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          BusinessTripFlightExpense:
            '../modules/business-trips/types.js#IGetBusinessTripsFlightsExpensesByIdsResult',
          BusinessTripOtherExpense:
            '../modules/business-trips/types.js#IGetBusinessTripsOtherExpensesByIdsResult',
          BusinessTripCompanyCost:
            '../modules/business-trips/types.js#IGetCompanyCostsByExpenseIdsResult',
          BusinessTripStop: '../modules/business-trips/types.js#IGetStopsByBusinessTripIdsResult',
          BusinessTripTravelAndSubsistenceExpense:
            '../modules/business-trips/types.js#IGetBusinessTripsTravelAndSubsistenceExpensesByIdsResult',
          BusinessTripCarRentalExpense:
            '../modules/business-trips/types.js#IGetBusinessTripsCarRentalExpensesByIdsResult',
          CardFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          ChargeMatch: '../modules/charges-matcher/types.js#ChargeMatchProto',
          ChargeMetadata: '../modules/charges/types.js#IGetChargesByIdsResult',
          ChargeSecurity: '../modules/foreign-securities/types.js#ChargeSecurityProto',
          Client: '../modules/financial-entities/types.js#IGetAllClientsResult',
          ClientIntegrations: '../modules/financial-entities/types.js#IGetAllClientsResult',
          CommonCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          CommonTransaction: 'string',
          ConversionCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          ConversionTransaction: 'string',
          CorporateTax:
            '../modules/corporate-taxes/types.js#IGetCorporateTaxesByCorporateIdsResult',
          CorporateTaxRulingComplianceReport:
            '../shared/types#CorporateTaxRulingComplianceReportProto',
          Contract: '../modules/contracts/types.js#IGetAllOpenContractsResult',
          ContractBilling: '../modules/documents/types.js#ContractBillingProto',
          ContractsBilling: '../modules/documents/types.js#ContractsBillingProto',
          Country: '../shared/enums.js#CountryCode as CountryCodeEnum',
          CreditcardBankCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          CreditInvoice: '../modules/documents/types.js#IGetAllDocumentsResult',
          CryptoWalletFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          DepreciationCategory:
            '../modules/depreciation/types.js#IGetAllDepreciationCategoriesResult',
          DepreciationCategoryAccount:
            '../modules/depreciation/types.js#IGetDepreciationCategoryAccountsByOwnerIdsResult',
          DepreciationRecord: '../modules/depreciation/types.js#IGetDepreciationRecordsByIdsResult',
          DepreciationDisposal:
            '../modules/depreciation/types.js#IGetDepreciationDisposalsByIdsResult',
          DepreciationReportResult: '../modules/reports/types.js#DepreciationReportResultProto',
          SavedReportView: '../modules/reports/types.js#IGetSavedReportViewsResult',
          Discussion: '../modules/discussions/types.js#DiscussionRow',
          DiscussionMessage: '../modules/discussions/types.js#DiscussionMessageRow',
          DividendCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          DocumentSuggestions: '../shared/types#DocumentSuggestionsProto',
          DynamicReportComment: '../modules/reports/types.js#IGetCommentsByThreadIdsResult',
          DynamicReportInfo: '../modules/reports/types.js#IGetTemplateResult',
          DynamicReportSnapshot: '../modules/reports/types.js#IGetSnapshotByIdResult',
          DynamicReportSnapshotMeta:
            '../modules/reports/types.js#IGetSnapshotsMetaByOwnerIdsResult',
          DynamicReportThread: '../modules/reports/types.js#IGetThreadsByTemplateResult',
          EmailIngestionLogEntry:
            '../modules/email-ingestion/types.js#IListEmailIngestionLogResult',
          EmailIngestionSenderTagRule:
            '../modules/email-ingestion/types.js#IGetSenderTagRulesResult',
          EmployeeExpense: '../modules/employee-expenses/types.js#EmployeeExpenseProto',
          EmployeeExpenseKind: '../modules/employee-expenses/types.js#EmployeeExpenseKindProto',
          EmployeeFundAccount: '../modules/payroll/types.js#EmployeeFundAccountProto',
          EmployeeTaxProfile: '../modules/payroll/types.js#EmployeeTaxProfileProto',
          EmployeeTerms: '../modules/payroll/types.js#EmployeeTermsProto',
          ExchangeRateGap: '../modules/ledger/types.js#ExchangeRateGapProto',
          ExchangeRates: 'TimelessDateString',
          ExpenseEmployee: '../modules/employee-expenses/types.js#ExpenseEmployeeProto',
          FinancialEntity:
            '../modules/financial-entities/types.js#IGetFinancialEntitiesByIdsResult',
          ForeignSecuritiesCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          FinancialAccountBalance:
            '../modules/financial-accounts/types.js#IGetAccountBalancesAtDatesResult',
          ForeignSecuritiesFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          GreenInvoiceClient: 'string',
          InternalTransferCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          InviteEmployeePayload: '../modules/payroll/types.js#InviteEmployeePayloadProto',
          InviteExpenseEmployeePayload:
            '../modules/employee-expenses/types.js#InviteExpenseEmployeePayloadProto',
          WorkerSelfServicePayload: '../modules/payroll/types.js#WorkerSelfServicePayloadProto',
          Invoice: '../modules/documents/types.js#IGetAllDocumentsResult',
          InvoiceReceipt: '../modules/documents/types.js#IGetAllDocumentsResult',
          IssuedDocumentInfo: '../modules/documents/types.js#IssuedDocumentInfoProto',
          LedgerBalanceUnbalancedEntity: '../shared/types#LedgerBalanceUnbalancedEntityProto',
          LedgerRecord: '../modules/ledger/types.js#IGetLedgerRecordsByChargesIdsResult',
          MyAccount: '../modules/auth/types.js#MyAccountProto',
          MyBusinessTrip: '../modules/employee-expenses/types.js#MyBusinessTripProto',
          MyExpenses: '../modules/employee-expenses/types.js#MyExpensesProto',
          MyPayroll: '../modules/payroll/types.js#MyPayrollProto',
          PayrollAudit: '../modules/payroll/types.js#PayrollAuditProto',
          PayrollAuditFinding: '../modules/payroll/types.js#PayrollAuditFindingProto',
          PayrollEarlierMonth: '../modules/payroll/types.js#PayrollEarlierMonthProto',
          PayrollEmployerSettings: '../modules/payroll/types.js#PayrollEmployerSettingsProto',
          PayrollFormFile: '../modules/payroll/types.js#PayrollFormFileProto',
          PayrollLeaveDay: '../modules/payroll/types.js#PayrollLeaveDayProto',
          PayrollMonthInputs: '../modules/payroll/types.js#PayrollMonthInputsProto',
          PayrollPreview: '../modules/payroll/types.js#PayrollPreviewProto',
          PayrollReconciliation: '../modules/payroll/types.js#PayrollReconciliationProto',
          PayrollReconciliationLine: '../modules/payroll/types.js#PayrollReconciliationLineProto',
          PayrollRun: '../modules/payroll/types.js#PayrollRunProto',
          PayrollRunComment: '../modules/payroll/types.js#PayrollRunCommentProto',
          PayrollRunFile: '../modules/payroll/types.js#PayrollRunFileProto',
          SalaryReimbursement: '../modules/payroll/types.js#SalaryReimbursementProto',
          SalaryReimbursementSuggestion:
            '../modules/payroll/types.js#SalaryReimbursementSuggestionProto',
          PayrollRunFilesResult: '../modules/payroll/types.js#PayrollRunFilesResultProto',
          PayrollSkippedWorker: '../modules/payroll/types.js#PayrollSkippedWorkerProto',
          PayrollTotals: '../modules/payroll/types.js#PayrollTotalsProto',
          PayrollWorkerDiff: '../modules/payroll/types.js#PayrollWorkerDiffProto',
          Payslip: '../modules/payroll/types.js#PayslipProto',
          PayslipYtd: '../modules/payroll/types.js#PayslipYtdProto',
          PensionOverview: '../modules/payroll/types.js#PensionOverviewProto',
          PensionOverviewWorker: '../modules/payroll/types.js#PensionOverviewWorkerProto',
          ProposedLedgerRecord: '../modules/ledger/types.js#IGetLedgerRecordsByChargesIdsResult',
          Ledger: '../shared/types#LedgerParentProto',
          LtdFinancialEntity: '../modules/financial-entities/types.js#IGetBusinessesByIdsResult',
          MiscExpense: '../modules/misc-expenses/types.js#IGetExpensesByChargeIdsResult',
          MonthlyVatCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          NetSuiteAccount: '../modules/netsuite/types.js#NetSuiteAccountProto',
          NetSuiteDocument: '../modules/netsuite/types.js#NetSuiteDocumentProto',
          NetSuiteEmployeeLink: '../modules/netsuite/types.js#NetSuiteEmployeeLinkProto',
          NetSuiteExpenseMapping: '../modules/netsuite/types.js#NetSuiteExpenseMappingProto',
          NetSuiteExpenseReport: '../modules/netsuite/types.js#NetSuiteExpenseReportProto',
          NetSuitePayable: '../modules/netsuite/types.js#NetSuitePayableProto',
          NetSuitePaymentBatch: '../modules/netsuite/types.js#NetSuitePaymentBatchProto',
          NetSuitePaymentItem: '../modules/netsuite/types.js#NetSuitePaymentItemProto',
          NetSuiteSettings: '../modules/netsuite/types.js#NetSuiteSettingsProto',
          NetSuiteTravelReportLine: '../modules/netsuite/types.js#NetSuiteTravelReportLineProto',
          NetSuiteTravelReportTrip: '../modules/netsuite/types.js#NetSuiteTravelReportTripProto',
          OtherDocument: '../modules/documents/types.js#IGetAllDocumentsResult',
          PersonalFinancialEntity:
            '../modules/financial-entities/types.js#IGetBusinessesByIdsResult',
          ProfitAndLossReportYear: '../modules/reports/types.js#ProfitAndLossReportYearProto',
          Proforma: '../modules/documents/types.js#IGetAllDocumentsResult',
          Receipt: '../modules/documents/types.js#IGetAllDocumentsResult',
          Report1214: '../modules/report-1214/types.js#Report1214Proto',
          Report1214File: '../modules/report-1214/types.js#Report1214FileProto',
          Report1214Profile: '../modules/report-1214/types.js#Report1214ProfileProto',
          Report1322: '../modules/report-1322/types.js#Report1322Proto',
          Report1323: '../modules/report-1323/types.js#Report1323Proto',
          Report973Profile: '../modules/report-973/types.js#Report973ProfileProto',
          ReportCommentaryRecord: '../modules/reports/types.js#CommentaryRecordProto',
          ReportCommentarySubRecord: '../modules/reports/types.js#CommentarySubRecordProto',
          FinancialCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          FinancialChargesGenerationResult:
            '../modules/charges/types.js#FinancialChargesGenerationResultProto',
          YearEndFinancialChargeInput:
            '../modules/charges/types.js#YearEndFinancialChargeInputProto',
          YearEndFinancialChargeSlot: '../modules/charges/types.js#YearEndFinancialChargeSlotProto',
          Salary: '../modules/salaries/types.js#IGetAllSalaryRecordsResult',
          VacationReserveSchedule:
            '../modules/ledger/helpers/vacation-reserve.helper.js#VacationReserveScheduleProto',
          VacationReserveLine:
            '../modules/ledger/helpers/vacation-reserve.helper.js#VacationReserveLineProto',
          EmployeeLeaveBalance: '../modules/salaries/types.js#IGetLeaveBalancesByOwnerResult',
          SalaryCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          Security: '../modules/foreign-securities/types.js#SecurityRow',
          SecuritiesContext: '../modules/admin-context/types.js#SecuritiesContextProto',
          SecuritiesFairValueChargeStatus:
            '../modules/charges/types.js#SecuritiesFairValueChargeStatusProto',
          SecuritiesFairValueMissingPrice:
            '../modules/ledger/types.js#SecurityMissingFairValuePrice',
          SecuritiesTaxCategoryAssignment:
            '../modules/admin-context/types.js#SecuritiesTaxCategoryAssignmentProto',
          SecurityBankBalance: '../modules/foreign-securities/types.js#SecurityBankBalanceProto',
          SecurityBusiness: '../modules/foreign-securities/types.js#SecurityBusinessRow',
          SecurityPrice:
            '../modules/foreign-securities/types.js#IGetSecurityPricesByBusinessIdsResult',
          SecurityBusinessHistory:
            '../modules/foreign-securities/types.js#SecurityBusinessHistoryProto',
          SecurityHistoryExecution:
            '../modules/foreign-securities/types.js#SecurityHistoryExecutionProto',
          SecurityHolding: '../modules/foreign-securities/types.js#SecurityHoldingProto',
          SecuritiesYearEndPrices:
            '../modules/foreign-securities/types.js#SecuritiesYearEndPricesProto',
          SecurityYearEndHolding:
            '../modules/foreign-securities/types.js#SecurityYearEndHoldingProto',
          SecurityPosition: '../modules/foreign-securities/types.js#SecurityPositionWithIdProto',
          SecurityMarketPrice: '../modules/foreign-securities/types.js#SecurityMarketPriceProto',
          SecurityEodPrice: '../modules/foreign-securities/types.js#SecurityEodPriceProto',
          SecurityEventDate: '../modules/foreign-securities/types.js#SecurityEventDateProto',
          SecurityEodPricesSyncResult:
            '../modules/foreign-securities/types.js#SecurityEodPricesSyncResultProto',
          SecurityMarketValue: '../modules/foreign-securities/types.js#SecurityMarketValueProto',
          SecurityCapitalGain: '../modules/foreign-securities/types.js#SecurityCapitalGainProto',
          SecurityCapitalGainLot:
            '../modules/foreign-securities/types.js#SecurityCapitalGainLotProto',
          SecurityExecution: '../modules/foreign-securities/types.js#SecurityExecutionRow',
          PaginatedSecurityExecutions:
            '../modules/foreign-securities/types.js#PaginatedSecurityExecutionsProto',
          SecurityIdentifier: '../modules/foreign-securities/types.js#SecurityIdentifierRow',
          Shaam6111Report: '../modules/reports/types.js#Shaam6111ReportProto',
          Shareholder: '../modules/report-1214/types.js#ShareholderProto',
          SortCode: '../modules/sort-codes/types.js#IGetSortCodesByIdsResult',
          Suggestions: '../modules/financial-entities/types.js#SuggestionsProto',
          Tag: '../modules/tags/types.js#IGetAllTagsResult',
          TaxCategory: '../modules/financial-entities/types.js#IGetAllTaxCategoriesResult',
          TaxIncentiveRegime: '../modules/tax-incentives/types.js#TaxIncentiveRegimeProto',
          TaxIncentivesForYear: '../modules/tax-incentives/types.js#TaxIncentivesForYearProto',
          TaxReportYear: '../modules/reports/types.js#TaxReportYearProto',
          OwnTransferCounterpartySet:
            '../modules/manual-automations/types.js#OwnTransferCounterpartySetProto',
          TransferOrderCounterpartyAssigned:
            '../modules/manual-automations/types.js#TransferOrderCounterpartyAssignedProto',
          Unprocessed: '../modules/documents/types.js#IGetAllDocumentsResult',
          VatReportRecord: '../modules/reports/helpers/vat-report.helper.js#RawVatReportRecord',
          VatReportResult: '../modules/reports/types.js#VatReportResultProto',
          VatReportIncompleteDocument:
            '../modules/reports/helpers/vat-report.helper.js#IncompleteVatReportDocument',
          Worker: '../modules/payroll/types.js#WorkerProto',
        },
      },
      plugins: ['typescript', 'typescript-resolvers'],
    },
    // The schema's enums and inputs, whichever client's documents use them. The client preset below
    // writes only those that the urql documents use.
    'packages/client/src/gql/schema-types.ts': {
      plugins: ['typescript'],
      config: {
        enumsAsConst: true,
        useTypeImports: true,
        onlyOperationTypes: true,
        skipTypename: true,
        scalars: CLIENT_SCALARS,
      },
    },
    'packages/client/src/gql/': {
      preset: 'client',
      presetConfig: {
        fragmentMasking: {
          unmaskFunctionName: 'getFragmentData',
        },
      },
      config: {
        enumType: 'const',
        useTypeImports: true,
        scalars: CLIENT_SCALARS,
      },
    },
    'packages/scraper-app/src/server/gql/index.ts': {
      plugins: ['typescript-operations'],
      config: {
        enumType: 'const',
        useTypeImports: true,
        scalars: {
          FileScalar: {
            input: 'File',
            output: 'string',
          },
          UUID: {
            input: 'string',
            output: 'string',
          },
        },
      },
    },
    'packages/email-ingestion-gateway/src/gql/index.ts': {
      plugins: ['typescript-operations'],
      config: {
        enumType: 'const',
        useTypeImports: true,
        scalars: {
          UUID: {
            input: 'string',
            output: 'string',
          },
        },
      },
    },
    // The MCP server's one document (the membership lookup). Generating its types is what
    // validates it against the schema; `typescript-operations` is self-contained, so no SDK.
    'packages/mcp-server/src/gql/index.ts': {
      plugins: ['typescript-operations'],
      config: {
        enumType: 'const',
        useTypeImports: true,
        scalars: {
          // The upstream client consumes the raw JSON response, where date
          // scalars arrive as ISO strings — represent them as `string` rather
          // than `Date`/`unknown` so tool handlers get the true runtime shape.
          TimelessDate: {
            input: 'string',
            output: 'string',
          },
          DateTime: {
            input: 'string',
            output: 'string',
          },
          UUID: {
            input: 'string',
            output: 'string',
          },
        },
      },
    },
  },
};

export default config;
