import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import gitignore from 'eslint-config-flat-gitignore';
import eslintPluginN from 'eslint-plugin-n';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import { fixupConfigRules } from '@eslint/compat';
import { FlatCompat } from '@eslint/eslintrc';
import js from '@eslint/js';
import graphqlPlugin from '@graphql-eslint/eslint-plugin';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const guildBaseConfig = require('@theguild/eslint-config/base');
const guildReactBaseConfig = require('@theguild/eslint-config/react-base');
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
});

// override @theguild's unicorn version with local
function replaceUnicornRules(set) {
  if (!set?.plugins?.unicorn) {
    return set;
  }
  const next = { ...set, plugins: { ...set.plugins, unicorn: eslintPluginUnicorn } };

  // unicorn v66 renamed `no-array-for-each` to `no-for-each`; @theguild/eslint-config still
  // references the old name, so remap it onto the current rule name to keep the config valid.
  if (set.rules?.['unicorn/no-array-for-each'] != null) {
    const { 'unicorn/no-array-for-each': renamed, ...rest } = set.rules;
    next.rules = { ...rest, 'unicorn/no-for-each': renamed };
  }
  return next;
}

// eslint-plugin-n v18 is ESM-only. Node.js 24 can require() ESM but returns the namespace object
// ({ default: plugin }) instead of the plugin itself, so FlatCompat registers a malformed plugin
// that lacks a `rules` property. Replace it in-place with the correctly ESM-imported instance.
function replaceNPlugin(set) {
  return set?.plugins?.n ? { ...set, plugins: { ...set.plugins, n: eslintPluginN } } : set;
}

function applyPluginReplacements(set) {
  return replaceNPlugin(replaceUnicornRules(set));
}

export default [
  gitignore(),
  {
    ignores: [
      'packages/old-accounter/',
      'packages/hashavshevet-mesh/',
      'packages/payper-mesh/',
      '**/__generated__/',
      // The documents the GraphQL processor extracts from the Relay screens. The Relay compiler
      // validates them, with its own directives and naming rules (packages/client/src/relay).
      'packages/client/src/relay/**/*.graphql',
      '**/schema.graphql',
      '**/__tests__/',
      '**/tests/',
      '**/vite.config.ts',
      '**/vitest.config.ts',
      'packages/*/scripts/',
      'packages/*/tools/',
      // Run with tsx and type-checked by the package's own tsconfig.bench.json.
      'packages/*/bench/',
      '**/.eslintrc.cjs',
      '**/.*rc.*js',
      '**/.bob/',
      '**/tsup.config.ts',
      '.pnp.*',
      '.yarn/',
      '**/*.pdf',
      '**/.claude/',
      // NetSuite SuiteScript 2.0 (ES5 AMD modules); its tests parse it as ES5 and load it.
      'packages/netsuite-bank-feed/src/FileCabinet/',
    ],
  },
  // @theguild entrypoint currently patches ESLint via @rushstack/eslint-patch,
  // which fails on ESLint 10. Load equivalent base configs directly.
  ...fixupConfigRules(compat.config(guildBaseConfig)).map(applyPluginReplacements),
  {
    languageOptions: {
      ecmaVersion: 5,
      sourceType: 'script',

      parserOptions: {
        // Resolve the nearest tsconfig.json per file. Replaces a `project` glob list that
        // silently matched nothing under packages/ and fell back to the (whole-repo) root
        // project, which OOM'd ESLint.
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },

    rules: {
      'no-console': 1,
      'import/no-default-export': 'off',
      // @theguild/eslint-config sets ignoreUsedVariables which was removed in unicorn v55+;
      // override here using the current option name with equivalent semantics.
      'unicorn/prefer-export-from': ['error', { checkUsedVariables: false }],
      // unicorn v65 added directory-name checking (checkDirectories defaults to true);
      // preserve pre-v65 behaviour of only checking file names.
      'unicorn/filename-case': ['error', { checkDirectories: false }],
    },
  },
  {
    files: ['**/*.{graphql,gql}'],

    plugins: {
      '@graphql-eslint': graphqlPlugin,
    },

    languageOptions: {
      parser: graphqlPlugin.parser,
      ecmaVersion: 5,
      sourceType: 'script',
    },

    rules: {
      // unicorn/no-empty-file accesses node.body.some() which is undefined in the GraphQL AST
      'unicorn/no-empty-file': 'off',
    },
  },
  {
    files: [
      'packages/client/src/**/*.{,c,m}{j,t}s{,x}',
      'packages/server/src/modules/*/typeDefs/*.graphql.ts',
    ],

    processor: graphqlPlugin.processor,
  },
  //   ...compat.extends('plugin:@graphql-eslint/schema-recommended').map(config => ({
  //     ...config,
  //     files: ['packages/server/src/modules/*/typeDefs/**/*.{graphql,gql}'],
  //   })),
  {
    // Setup recommended config for schema files
    files: ['packages/server/src/modules/*/typeDefs/**/*.{graphql,gql}'],
    rules: graphqlPlugin.configs['flat/schema-recommended'].rules,
  },
  {
    files: ['packages/server/src/modules/*/typeDefs/**/*.{graphql,gql}'],

    rules: {
      '@graphql-eslint/description-style': [
        'error',
        {
          style: 'inline',
        },
      ],

      '@graphql-eslint/strict-id-in-types': [
        'error',
        {
          acceptedIdNames: ['id', 'documentId'],
          acceptedIdTypes: ['ID', 'UUID'],

          exceptions: {
            types: [
              'AcceptInvitationPayload',
              'AccountantApprovalStatus',
              'AnnualId',
              'AutoMatchChargesResult',
              'BatchUpdateChargesSuccessfulResult',
              'BatchUpdateChargesTagsSuccessfulResult',
              'BusinessAddressDetails',
              'BusinessDetailsFilledFromTransferOrder',
              'BusinessDetailsOverrideProposed',
              'BusinessEmailConfig',
              'BusinessTripSummary',
              'BusinessTripSummaryRow',
              'ChangedField',
              'ChargeConnection',
              'ChargeEdge',
              'ChargeCounterpartySuggestion',
              'ChargeGeneralFeesSuggestion',
              'ChargeMatch',
              'ChargeMatchesResult',
              'ChargeMetadata',
              'ChargesAwaitingMatchResult',
              'ChargesMergedByReference',
              'ChargeSuggestions',
              'ChargesWithLedgerChangesResult',
              'CommonError',
              'ConnectionPageInfo',
              'ConversionRate',
              'CreditcardDebitDateFilled',
              'DateRange',
              'DeelChargeSynced',
              'DepreciationDisposalComputation',
              'DepreciationForm1342',
              'DepreciationForm1342Column',
              'DepreciationForm1342Footer',
              'DepreciationForm1342GroupHeading',
              'DepreciationForm1342Header',
              'DepreciationForm1342Instruction',
              'DepreciationForm1342Note',
              'DepreciationForm1342Representative',
              'DepreciationForm1342SubColumn',
              'DepreciationForm1342Texts',
              'DiscussionConnection',
              'DiscussionCounts',
              'DiscussionEdge',
              'DiscussionPerson',
              'DiscussionSummary',
              'DocumentDiscount',
              'DocumentDraft',
              'DocumentIncomeRecord',
              'DocumentPaymentRecord',
              'DocumentSuggestions',
              'DocumentValidationCheck',
              'DynamicReportLeafApproval',
              'DynamicReportNodeData',
              'DynamicReportSnapshotValue',
              'EmailIngestionLogPage',
              'EmailTreatmentAttachments',
              'EmailTreatmentInternalLink',
              'EmailTreatmentStripe',
              'EmailTreatmentSummary',
              'ExchangeRateGap',
              'ExchangeRates',
              'ExchangeRatesSyncResult',
              'ExchangeRateSyncConflict',
              'FinancialAmount',
              'FinancialIntAmount',
              'ForeignFeeTransactionFlagged',
              'GenerateApiKeyPayload',
              'GeneratedLedgerRecords',
              'GreenInvoiceClient',
              'GreenInvoiceDiscount',
              'GreenInvoiceIncome',
              'GreenInvoicePayment',
              'ImportShaamFileResult',
              'IncomeExpenseChart',
              'IncomeExpenseChartMonthData',
              'IngestEmailSuccess',
              'IsraeliCorporationAddress',
              'Ledger',
              'LedgerBalanceInfo',
              'LedgerBalanceUnbalancedEntity',
              'LedgerValidation',
              'ManualAutomationsRun',
              'ManualAutomationStepStatus',
              'MergeChargeSuccessfulResult',
              'MergedCharge',
              'MissingFinancialAccountTaxCategory',
              'MissingSecurityPrices',
              'NewDocumentInfo',
              'PageInfo',
              'PaginatedCharges',
              'PaginatedBusinesses',
              'PaginatedFinancialEntities',
              'PaginatedSecurityExecutions',
              'PCNFileResult',
              'PCNRawData',
              'PoalimSecurityBalancesUploadResult',
              'PoalimSecurityPriceChange',
              'PoalimSecurityPricesApplyResult',
              'PoalimSecurityPriceTarget',
              'PoalimSecurityPriceUploadResult',
              'PriceIndexLinkage',
              'PriceIndexSyncResult',
              'PriceIndexValue',
              'ProposedLedgerRecord',
              'Report1214Amount',
              'Report1214AmountOverride',
              'Report1214Attachments',
              'Report1214BankAccount',
              'Report1214BeneficiaryEnterprise',
              'Report1214CapitalGainsReasons',
              'Report1214CapitalGainsSummary',
              'Report1214CompanyDetails',
              'Report1214CompanyOverrides',
              'Report1214Declarations',
              'Report1214FamilyCompany',
              'Report1214Issue',
              'Report1214OmittedZeroCode',
              'Report1214OtherTaxableIncome',
              'Report1214Phone',
              'Report1214Preparer',
              'Report1214QualifyingCompany',
              'Report1214RdInvestment',
              'Report1214RelatedCompany',
              'Report1214SpecialYear',
              'Report1214Validation',
              'Report973CellOverride',
              'Report973CompetitiveEnterprise',
              'Report973Declaration',
              'Report973EffectivePartEBaseline',
              'Report973EffectivePartDInputs',
              'Report973EffectiveRndClassificationOverride',
              'Report973GroupFigures',
              'Report973KnowledgeAcquisition',
              'Report973PartDInputs',
              'Report973PartEBaseline',
              'Report973PartFInputs',
              'Report973Regulation10',
              'Report973RndClassificationOverride',
              'ReportCommentary',
              'ReportCommentaryRecord',
              'ReportCommentarySubRecord',
              'ScraperAccountBankDetails',
              'ScraperAccountsSetUp',
              'ScraperMissingAccount',
              'ScraperUploadResult',
              'SecuritiesYearEndPrices',
              'SecurityEodPrice',
              'SecurityEodPricesSyncFailure',
              'SecurityEodPricesSyncResult',
              'Shaam6111Header',
              'Shaam6111ReportEntry',
              'Shaam6111Validation',
              'Shaam6111ValidationIssue',
              'SicknessDays',
              'SuggestionTransactionRule',
              'Suggestions',
              'SuggestionsEmailListenerConfig',
              'SwiftTransferStatus',
              'TaxAdvancesRate',
              'TaxIncentiveApproval',
              'TransactionSuggestions',
              'TransferOrderCounterpartyAssigned',
              'UncategorizedTransaction',
              'UncategorizedTransactionGroup',
              'UncategorizedTransactionGroupTotal',
              'UncategorizedTransactionGroupsResult',
              'UniformFormat',
              'UpdateChargeSuccessfulResult',
              'UpdatedTransactionsSuccessfulResult',
              'UserContext',
              'ValueDateRestatement',
              'VatReportResult',
              'VatReportRecord',
              'VatReportSummary',
              'VacationDays',
              'ValidationData',
              'YearlyLedgerReportFinancialEntityInfo',
              'YearOfRelevance',
            ],
          },
        },
      ],
    },
  },
  //   ...compat.extends('plugin:@graphql-eslint/operations-recommended').map(config => ({
  //     ...config,
  //     files: ['packages/client/src/**/**/*.{graphql,gql}'],
  //   })),
  {
    // Setup recommended config for operations files
    files: ['packages/client/src/**/*.{graphql,gql}'],
    rules: graphqlPlugin.configs['flat/operations-recommended'].rules,
  },
  {
    files: ['packages/client/src/**/*.{graphql,gql}'],

    rules: {
      '@graphql-eslint/unique-operation-name': 'error',
      '@graphql-eslint/unique-fragment-name': 'error',

      '@graphql-eslint/known-directives': [
        'warn',
        {
          ignoreClientDirectives: ['@defer', '@stream'],
        },
      ],
    },
  },
  ...fixupConfigRules(compat.config(guildReactBaseConfig)).map(config => {
    return {
      ...applyPluginReplacements(config),
      files: ['packages/client/src/**/*.{,c,m}{j,t}s{,x}'],
    };
  }),
  {
    files: ['packages/client/src/**/*.{,c,m}{j,t}s{,x}'],

    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // Mantine is gone from the client: the packages are uninstalled and nothing imports
    // them. This rule keeps it that way, and gives anyone reaching for a Mantine component
    // the pointer to shadcn/ui and Tailwind instead.
    //
    // Deliberately the whole package rather than `src/`: `MantineProvider` lived in
    // `.storybook/preview.tsx` until the teardown, so a `src`-only glob would let it back in
    // through the one file that had it last.
    files: ['packages/client/**/*.{,c,m}{j,t}s{,x}'],

    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@mantine/*'],
              message:
                'Mantine has been removed from this project. Use src/components/ui/ (shadcn) or Tailwind utilities instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['server/**'],

    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['packages/migrations/**'],
    rules: {
      'unicorn/filename-case': 0,
      'promise/no-nesting': 1,
    },
  },
  {
    files: ['packages/migrations/**/*.cjs', 'packages/server/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['*.config.mjs', 'eslint.config.mjs', 'prettier.config.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['**/resolvers/**/*.ts', '**/services/**/*.ts', '**/providers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['pg'],
              message: 'Do not import "pg" directly. Use TenantAwareDBClient for RLS enforcement.',
            },
            {
              group: ['**/db.provider*', '**/app-providers/db.provider*'],
              message:
                'Providers must inject TenantAwareDBClient for RLS enforcement. Only migrations, scripts, and explicitly exempt global/auth providers can access DBProvider directly.',
            },
          ],
        },
      ],
    },
  },
  {
    // The form 973 domain core is pure TypeScript: types, calculators, rules and the form layout,
    // with no database, dependency injection or GraphQL. The server module maps its data onto it.
    // Keeping it free of providers is what makes it unit-testable without a database and reusable
    // by later stages. `report-973/domain/__tests__/purity.test.ts` checks the same from the
    // source text, since ESLint does not lint `__tests__`.
    files: ['packages/server/src/modules/report-973/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'graphql-modules',
              message:
                'The form 973 domain is pure: no dependency injection. Inject providers in the module and pass plain data in.',
            },
            {
              name: 'pg',
              message: 'The form 973 domain is pure: no database access. Pass plain data in.',
            },
          ],
          patterns: [
            {
              group: ['@pgtyped/*'],
              message: 'The form 973 domain is pure: no database access or generated SQL types.',
            },
            {
              group: ['**/providers', '**/providers/**', '**/*.provider', '**/*.provider.js'],
              message:
                'The form 973 domain must not import providers: the module calls the domain, never the reverse.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      // Exempt global/auth providers that need direct DB access for RLS bypass to function
      'packages/server/src/modules/auth/providers/auth-context.provider.ts',
      'packages/server/src/modules/auth/providers/accept-invitations.provider.ts',
      // pending-invitations.provider.ts serves callers with no membership at all,
      // so TenantAwareDBClient would throw UNAUTHENTICATED. Isolation comes from
      // filtering on an identity-provider-verified email, never a client-supplied one.
      'packages/server/src/modules/auth/providers/pending-invitations.provider.ts',
      'packages/server/src/modules/business-trips/providers/business-trips-tax-variables.provider.ts',
      'packages/server/src/modules/countries/providers/countries.provider.ts',
      'packages/server/src/modules/depreciation/providers/depreciation-categories.provider.ts',
      // Global exchange-rates reference data (no owner_id); the BOI sync also runs outside DI
      'packages/server/src/modules/exchange-rates/providers/exchange-rates-sync.provider.ts',
      'packages/server/src/modules/exchange-rates/providers/fiat-exchange.provider.ts',
      // Global CBS price-index reference data (no owner_id); the sync also runs outside DI
      'packages/server/src/modules/price-indexes/providers/price-index-sync.provider.ts',
      'packages/server/src/modules/price-indexes/providers/price-indexes.provider.ts',
      // Global EODHD day-end prices (no owner_id); the sync also runs outside DI, and reads every
      // tenant's holdings in a READ ONLY transaction with the read scope widened
      'packages/server/src/modules/foreign-securities/providers/security-eod-prices-sync.provider.ts',
      'packages/server/src/modules/vat/providers/vat.provider.ts',
      // email-ingestion-ingest.provider.ts uses raw pool intentionally: the ingest endpoint is
      // called with gateway_control_plane auth (empty businessId), so TenantAwareDBClient would
      // throw UNAUTHENTICATED. Tenant isolation is enforced via explicit owner_id parameters.
      'packages/server/src/modules/email-ingestion/providers/email-ingestion-control.provider.ts',
      'packages/server/src/modules/email-ingestion/providers/email-ingestion-ingest.provider.ts',
      // The email log writer runs in the same control-plane context, on a tenant-pinned client.
      'packages/server/src/modules/email-ingestion/providers/email-ingestion-log-writer.provider.ts',
      // Exempt migrations, scripts, and tests that may need direct DB access for setup, maintenance, or testing purposes
      '**/migrations/**/*.ts',
      '**/scripts/**/*.ts',
      '**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
];
