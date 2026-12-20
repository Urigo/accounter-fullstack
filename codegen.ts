import type { CodegenConfig } from '@graphql-codegen/cli';

const CLIENT_PLUCK = { globalGqlIdentifierName: [], modules: [] };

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
    './packages/gmail-listener/src/server-requests.ts',
    './packages/scraper-app/src/server/graphql/mutations.ts',
    './packages/email-ingestion-gateway/src/graphql/mutations.ts',
    './packages/mcp-server/src/tools/*.ts',
    // Report tools live one level down (`tools/reports/`); `*.ts` above does not
    // descend, and `**` would also sweep in the `__tests__` fixtures.
    './packages/mcp-server/src/tools/reports/*.ts',
    // The membership bootstrap issues its own query outside src/tools, so it
    // needs listing explicitly — otherwise it is the one MCP document nothing
    // validates against the schema.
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
          AnnualAuditSetupCheck: '../modules/annual-audit/types.js#AnnualAuditSetupCheckProto',
          AnnualAuditSetupChecks: '../modules/annual-audit/types.js#AnnualAuditSetupChecksProto',
          AnnualAuditCutoff: '../modules/annual-audit/types.js#AnnualAuditCutoffProto',
          AnnualAuditAccrualAccountBalance:
            '../modules/annual-audit/types.js#AnnualAuditAccrualAccountProto',
          AnnualAuditAccrualChargeBalance:
            '../modules/annual-audit/types.js#AnnualAuditAccrualChargeProto',
          AnnualAuditCutoffBill: '../modules/annual-audit/types.js#AnnualAuditCutoffBillProto',
          AnnualAuditCutoffBillDocument:
            '../modules/annual-audit/types.js#AnnualAuditCutoffBillDocumentProto',
          AnnualAuditCutoffSettings:
            '../modules/annual-audit/types.js#AnnualAuditCutoffSettingsProto',
          AnnualAuditCutoffShareChoice:
            '../modules/annual-audit/types.js#AnnualAuditCutoffShareChoiceProto',
          AnnualAuditStatedPeriod: '../modules/annual-audit/types.js#AnnualAuditStatedPeriodProto',
          AnnualAuditAmbiguousPeriod:
            '../modules/annual-audit/types.js#AnnualAuditAmbiguousPeriodProto',
          BalanceTransactions:
            '../modules/reports/types.js#IGetNormalizedBalanceTransactionsResult',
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
          Country: '../shared/enums.js#CountryCode as CountryCodeEnum',
          CreditcardBankCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          CreditInvoice: '../modules/documents/types.js#IGetAllDocumentsResult',
          CryptoWalletFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          DepreciationCategory:
            '../modules/depreciation/types.js#IGetAllDepreciationCategoriesResult',
          DepreciationRecord: '../modules/depreciation/types.js#IGetDepreciationRecordsByIdsResult',
          DepreciationDisposal:
            '../modules/depreciation/types.js#IGetDepreciationDisposalsByIdsResult',
          DepreciationReportResult: '../modules/reports/types.js#DepreciationReportResultProto',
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
          EmployeeFundAccount: '../modules/payroll/types.js#EmployeeFundAccountProto',
          EmployeeTaxProfile: '../modules/payroll/types.js#EmployeeTaxProfileProto',
          EmployeeTerms: '../modules/payroll/types.js#EmployeeTermsProto',
          ExchangeRateGap: '../modules/ledger/types.js#ExchangeRateGapProto',
          ExchangeRates: 'TimelessDateString',
          FinancialEntity:
            '../modules/financial-entities/types.js#IGetFinancialEntitiesByIdsResult',
          ForeignSecuritiesCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          FinancialAccountBalance:
            '../modules/financial-accounts/types.js#IGetLatestAccountBalancesResult',
          ForeignSecuritiesFinancialAccount:
            '../modules/financial-accounts/types.js#IGetFinancialAccountsByOwnerIdsResult',
          GreenInvoiceClient: 'string',
          IncomeExpenseChartMonthData: '../modules/charts/types.js#MonthDataProto',
          InternalTransferCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          InviteEmployeePayload: '../modules/payroll/types.js#InviteEmployeePayloadProto',
          WorkerSelfServicePayload: '../modules/payroll/types.js#WorkerSelfServicePayloadProto',
          Invoice: '../modules/documents/types.js#IGetAllDocumentsResult',
          InvoiceReceipt: '../modules/documents/types.js#IGetAllDocumentsResult',
          IssuedDocumentInfo: '../modules/documents/types.js#IssuedDocumentInfoProto',
          LedgerBalanceUnbalancedEntity: '../shared/types#LedgerBalanceUnbalancedEntityProto',
          LedgerRecord: '../modules/ledger/types.js#IGetLedgerRecordsByChargesIdsResult',
          MyPayroll: '../modules/payroll/types.js#MyPayrollProto',
          PayrollAudit: '../modules/payroll/types.js#PayrollAuditProto',
          PayrollAuditFinding: '../modules/payroll/types.js#PayrollAuditFindingProto',
          PayrollEmployerSettings: '../modules/payroll/types.js#PayrollEmployerSettingsProto',
          PayrollFormFile: '../modules/payroll/types.js#PayrollFormFileProto',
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
          OtherDocument: '../modules/documents/types.js#IGetAllDocumentsResult',
          PersonalFinancialEntity:
            '../modules/financial-entities/types.js#IGetBusinessesByIdsResult',
          ProfitAndLossReportYear: '../modules/reports/types.js#ProfitAndLossReportYearProto',
          Proforma: '../modules/documents/types.js#IGetAllDocumentsResult',
          Receipt: '../modules/documents/types.js#IGetAllDocumentsResult',
          Report1214: '../modules/report-1214/types.js#Report1214Proto',
          Report1214Profile: '../modules/report-1214/types.js#Report1214ProfileProto',
          Report973Profile: '../modules/report-973/types.js#Report973ProfileProto',
          ReportCommentaryRecord: '../modules/reports/types.js#CommentaryRecordProto',
          ReportCommentarySubRecord: '../modules/reports/types.js#CommentarySubRecordProto',
          FinancialCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          Salary: '../modules/salaries/types.js#IGetAllSalaryRecordsResult',
          VacationReserveSchedule:
            '../modules/ledger/helpers/vacation-reserve.helper.js#VacationReserveScheduleProto',
          VacationReserveLine:
            '../modules/ledger/helpers/vacation-reserve.helper.js#VacationReserveLineProto',
          EmployeeLeaveBalance: '../modules/salaries/types.js#IGetLeaveBalancesByOwnerResult',
          SalaryCharge: '../modules/charges/types.js#IGetChargesByIdsResult',
          Security: '../modules/foreign-securities/types.js#SecurityRow',
          SecuritiesContext: '../modules/admin-context/types.js#SecuritiesContextProto',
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
          TransferOrderCounterpartyAssigned:
            '../modules/manual-automations/types.js#TransferOrderCounterpartyAssignedProto',
          Unprocessed: '../modules/documents/types.js#IGetAllDocumentsResult',
          VatReportRecord: '../modules/reports/helpers/vat-report.helper.js#RawVatReportRecord',
          VatReportResult: '../modules/reports/types.js#VatReportResultProto',
          Worker: '../modules/payroll/types.js#WorkerProto',
        },
      },
      plugins: ['typescript', 'typescript-resolvers'],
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
        scalars: {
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
        },
      },
    },
    'packages/gmail-listener/src/gql/': {
      preset: 'client',
      config: {
        documentMode: 'string',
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
    'packages/scraper-app/src/server/gql/index.ts': {
      plugins: ['typescript-operations', 'typescript-graphql-request'],
      config: {
        enumType: 'const',
        useTypeImports: true,
        rawRequest: true,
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
      plugins: ['typescript-operations', 'typescript-graphql-request'],
      config: {
        enumType: 'const',
        useTypeImports: true,
        rawRequest: true,
        scalars: {
          UUID: {
            input: 'string',
            output: 'string',
          },
        },
      },
    },
    // The MCP server calls the GraphQL API through its own read-only upstream
    // client (not graphql-request), so it only needs the operation result and
    // variables types — no SDK. `typescript-operations` is self-contained here:
    // it emits the referenced input/enum types alongside inline operation types,
    // giving tool handlers end-to-end inferred types in place of hand-written
    // interfaces.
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
