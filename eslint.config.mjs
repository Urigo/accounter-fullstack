// ESLint runs only the GraphQL rules (@graphql-eslint): the schema in the server's typeDefs and
// the operations in the client. Everything else, JavaScript and TypeScript, is linted by Oxlint
// (`.oxlintrc.json`), which cannot parse GraphQL. `yarn lint` runs both.
import gitignore from 'eslint-config-flat-gitignore';
import graphqlPlugin from '@graphql-eslint/eslint-plugin';

/**
 * Parser for the files the GraphQL processor reads operations and typeDefs from. ESLint still
 * parses each such file after the processor has pulled its GraphQL out, but no rule runs on it
 * (Oxlint lints JS and TS), so an empty program is all it needs. A real TypeScript parser here
 * (@typescript-eslint/parser) would tie ESLint to the TypeScript 6 compiler API, which TypeScript 7
 * no longer has.
 */
const graphqlHostFileParser = {
  meta: { name: 'graphql-host-file-parser', version: '1.0.0' },
  parse(code) {
    const lines = code.split(/\r\n|[\n\r\u2028\u2029]/);
    return {
      type: 'Program',
      body: [],
      sourceType: 'module',
      comments: [],
      tokens: [],
      range: [0, code.length],
      loc: {
        start: { line: 1, column: 0 },
        end: { line: lines.length, column: lines.at(-1).length },
      },
    };
  },
};

/**
 * Every query and mutation needs a description: AI agents find operations by searching them. This is
 * `require-description` with `rootField`, which matches nothing in the installed version
 * (https://github.com/graphql-hive/graphql-eslint/issues/2974).
 */
const describeRootFields = {
  create: context => ({
    ':matches(ObjectTypeDefinition, ObjectTypeExtension)[name.value=/^(Query|Mutation|Subscription)$/] > FieldDefinition'(
      node,
    ) {
      if (!node.description?.value.trim()) {
        context.report({ node, message: `Describe \`${node.name.value}\`` });
      }
    },
  }),
};

export default [
  gitignore(),
  {
    ignores: [
      'packages/old-accounter/',
      'packages/hashavshevet-mesh/',
      'packages/payper-mesh/',
      '**/__generated__/',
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
    ],
  },
  {
    // \`eslint-disable\` comments in JS and TS files are for Oxlint's rules, which ESLint no longer runs.
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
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
  },
  {
    files: [
      'packages/client/src/**/*.{,c,m}{j,t}s{,x}',
      'packages/server/src/modules/*/typeDefs/*.graphql.ts',
    ],

    // The host files are read only so the processor can pull their GraphQL out; no JS or TS
    // rule runs here (Oxlint lints them).
    languageOptions: {
      parser: graphqlHostFileParser,
    },
    processor: graphqlPlugin.processor,
  },
  {
    // Setup recommended config for schema files
    files: ['packages/server/src/modules/*/typeDefs/**/*.{graphql,gql}'],
    rules: graphqlPlugin.configs['flat/schema-recommended'].rules,
  },
  {
    files: ['packages/server/src/modules/*/typeDefs/**/*.{graphql,gql}'],

    plugins: { accounter: { rules: { 'describe-root-fields': describeRootFields } } },
    rules: {
      'accounter/describe-root-fields': 'error',
      // Style, or a limit without a reason of its own.
      '@graphql-eslint/description-style': 'off',
      '@graphql-eslint/no-typename-prefix': 'off',
      // Most of our types without an `id` have none to give: results, summaries, report rows.
      '@graphql-eslint/strict-id-in-types': 'off',
    },
  },
  {
    // Setup recommended config for operations files
    files: ['packages/client/src/**/*.{graphql,gql}'],
    rules: graphqlPlugin.configs['flat/operations-recommended'].rules,
  },
  {
    files: ['packages/client/src/**/*.{graphql,gql}'],

    rules: {
      '@graphql-eslint/known-directives': [
        'error',
        {
          ignoreClientDirectives: ['@defer', '@stream'],
        },
      ],

      // The recommended options also forbid names that end in `Query` or `Mutation`. Relay requires
      // them, so a screen can use its final operation names before it moves there.
      '@graphql-eslint/naming-convention': [
        'error',
        {
          VariableDefinition: 'camelCase',
          OperationDefinition: 'PascalCase',
          FragmentDefinition: 'PascalCase',
        },
      ],

      // urql has no normalized cache here, and Relay's compiler adds the ids it needs.
      '@graphql-eslint/require-selections': 'off',
      '@graphql-eslint/selection-set-depth': 'off',
    },
  },
];
