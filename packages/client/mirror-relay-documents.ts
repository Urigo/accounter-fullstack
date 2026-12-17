import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  Kind,
  print,
  type DirectiveNode,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';

/**
 * Writes Relay copies of urql queries (`src/relay/mirrored/`), so that a screen can fetch through
 * Relay and its store while its components keep reading the fields they read today.
 *
 * The urql query stays the one place its fields are listed, with the fragments of the components
 * that read them, and its generated types stay the types of the data. This script copies it, and
 * `mirrored-documents.test.ts` fails when a copy is out of date.
 *
 *     yarn workspace @accounter/client mirror:relay
 *     yarn generate:relay
 *
 * What the copy changes, because Relay reads differently from urql:
 *
 * - urql hands a component the whole object with every nested fragment's fields on it, while
 *   Relay masks a spread fragment. So every fragment spread becomes an inline fragment.
 * - Relay places a deferred fragment by its label and path, and reading one suspends until it
 *   arrives. These screens read the whole result at once, so `@defer` and `@stream` are dropped.
 * - Relay names an operation after its file: `BusinessScreen` becomes `BusinessScreenQuery` in
 *   `business-screen.ts`.
 */

/** The urql queries copied, by operation name. Each is exported as `<name>Document` by codegen. */
export const MIRRORED_QUERIES = [
  // The business and tax category pages
  'BusinessScreen',
  'TaxCategoryScreen',
  // Their tabs
  'BusinessTransactionsSection',
  'RecentBusinessIssuedDocuments',
  'FinancialEntityLedgerSection',
  'BusinessLedgerInfo',
  'BusinessSecuritySection',
  'ClientContractsSection',
  'ClientIntegrationsSectionGreenInvoice',
  'ContractBasedDocumentDraft',
  'IsraeliCorporationLookup',
  'AdminFinancialAccountsSection',
  'SecuritiesSettingsSection',
  'DepreciationSettingsSection',
  'TaxIncentivesSection',
  'BenefitedIntangibleAssetsSection',
  'EmailIngestionSenderTagRules',
  'EmailIngestionLog',
] as const;

export const MIRRORED_DIR = path.join(import.meta.dirname, 'src/relay/mirrored');

const DROPPED_DIRECTIVES = new Set(['defer', 'stream']);
const kept = (directives: readonly DirectiveNode[] | undefined): DirectiveNode[] =>
  (directives ?? []).filter(directive => !DROPPED_DIRECTIVES.has(directive.name.value));

const name = (value: string) => ({ kind: Kind.NAME, value }) as const;
const lowerFirst = (text: string): string => text[0]!.toLowerCase() + text.slice(1);
const kebab = (text: string): string => text.replace(/(?<!^)([A-Z])/g, '-$1').toLowerCase();

export const mirroredFileName = (operation: string): string => `${kebab(operation)}.ts`;
export const mirroredQueryName = (operation: string): string => `${operation}Query`;
export const mirroredConstName = (operation: string): string => `${lowerFirst(operation)}Query`;

/** The urql query `operation` of `document`, with every fragment inlined, renamed for Relay. */
export function mirrorQuery(document: DocumentNode, operation: string): OperationDefinitionNode {
  const fragments = new Map<string, FragmentDefinitionNode>();
  let query: OperationDefinitionNode | undefined;
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    } else if (
      definition.kind === Kind.OPERATION_DEFINITION &&
      definition.name?.value === operation
    ) {
      query = definition;
    }
  }
  if (!query || query.operation !== 'query') {
    throw new Error(`The document does not define the query ${operation}.`);
  }

  const copy = (selectionSet: SelectionSetNode): SelectionSetNode => ({
    kind: Kind.SELECTION_SET,
    selections: selectionSet.selections.map(selection => {
      if (selection.kind === Kind.FIELD) {
        return {
          ...selection,
          directives: kept(selection.directives),
          selectionSet: selection.selectionSet && copy(selection.selectionSet),
        };
      }
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        return {
          ...selection,
          directives: kept(selection.directives),
          selectionSet: copy(selection.selectionSet),
        };
      }
      const fragment = fragments.get(selection.name.value);
      if (!fragment) {
        throw new Error(`Fragment ${selection.name.value} is spread but not defined.`);
      }
      return {
        kind: Kind.INLINE_FRAGMENT,
        typeCondition: fragment.typeCondition,
        directives: kept(selection.directives),
        selectionSet: copy(fragment.selectionSet),
      };
    }),
  });

  return {
    ...query,
    name: name(mirroredQueryName(operation)),
    selectionSet: copy(query.selectionSet),
  };
}

const indent = (text: string, spaces: number): string =>
  text
    .split('\n')
    .map(line => (line ? ' '.repeat(spaces) + line : line))
    .join('\n');

/** The source of one mirrored file, before formatting. */
export function mirroredSource(operation: string, query: OperationDefinitionNode): string {
  const types = `${operation}Query`;
  return `// Written by \`yarn workspace @accounter/client mirror:relay\` (mirror-relay-documents.ts)
// from the urql query \`${operation}\`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type { ${types}, ${types}Variables } from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const ${mirroredConstName(operation)}: MirroredQuery<${types}, ${types}Variables> = graphql\`
${indent(print(query), 2)}
\`;
`;
}

async function main(): Promise<void> {
  const [documents, prettier] = await Promise.all([
    import('./src/gql/graphql.js') as Promise<Record<string, unknown>>,
    import('prettier'),
  ]);
  for (const operation of MIRRORED_QUERIES) {
    const document = documents[`${operation}Document`] as DocumentNode | undefined;
    if (!document) {
      throw new Error(`Codegen exports no ${operation}Document: is the query still there?`);
    }
    const file = path.join(MIRRORED_DIR, mirroredFileName(operation));
    const source = mirroredSource(operation, mirrorQuery(document, operation));
    const options = await prettier.resolveConfig(file);
    writeFileSync(file, await prettier.format(source, { ...options, filepath: file }));
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  }
}

// Run as a command, not imported (by the test that checks the copies are up to date).
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
