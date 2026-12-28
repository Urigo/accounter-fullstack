import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  Kind,
  print,
  type DirectiveNode,
  type DocumentNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from 'graphql';

/**
 * Writes Relay copies of the urql fragments that Relay screens hand to components urql screens use
 * too (a transactions, documents or ledger table, the document preview), into
 * `src/relay/shared-fragments.ts`.
 *
 * Those components read the urql fragment, and its generated type is the type of their data. A
 * Relay screen spreads the copy with `@relay(mask: false)`, which puts the same fields in its own
 * data, and hands them over. The urql fragment stays the one place the fields are listed: this
 * script copies it, and `shared-fragments.test.ts` fails when a copy is out of date.
 *
 * Everything else on the Relay screens is a Relay fragment of its own, beside its component.
 *
 *   yarn workspace @accounter/client mirror:fragments
 *   yarn generate:relay
 */
export const SHARED_FRAGMENTS = [
  'TransactionForTransactionsTableFields',
  'TransactionToDownloadForTransactionsTableFields',
  'TableDocumentsRowFields',
  'LedgerRecordsTableFields',
  'SecurityDescriptorFields',
  'SecurityExecutionFields',
  'IssueDocumentClientFields',
  'NewDocumentDraft',
  'DiscussionViewFields',
  'TableSalariesFields',
] as const;

export const SHARED_FRAGMENTS_FILE = path.join(
  import.meta.dirname,
  'src/relay/shared-fragments.ts',
);

/** The name of the Relay copy: the file's name first, as the Relay compiler requires. */
export const sharedFragmentName = (fragment: string): string => `sharedFragments_${fragment}`;

const DROPPED_DIRECTIVES = new Set(['defer', 'stream']);
const kept = (directives: readonly DirectiveNode[] | undefined): DirectiveNode[] =>
  (directives ?? []).filter(directive => !DROPPED_DIRECTIVES.has(directive.name.value));

const name = (value: string) => ({ kind: Kind.NAME, value }) as const;
const lowerFirst = (text: string): string => text[0]!.toLowerCase() + text.slice(1);

/**
 * A Relay copy of `fragment`: the same type and fields, with the fragments it spreads inlined
 * (a urql fragment's own spreads have no Relay copy) and `@defer` / `@stream` dropped.
 */
export function mirrorFragment(document: DocumentNode, fragment: string): FragmentDefinitionNode {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  const root = fragments.get(fragment);
  if (!root) {
    throw new Error(`The document does not define the fragment ${fragment}.`);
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
      const spread = fragments.get(selection.name.value);
      if (!spread) {
        throw new Error(`Fragment ${selection.name.value} is spread but not defined.`);
      }
      return {
        kind: Kind.INLINE_FRAGMENT,
        typeCondition: spread.typeCondition,
        directives: kept(selection.directives),
        selectionSet: copy(spread.selectionSet),
      };
    }),
  });

  return {
    ...root,
    name: name(sharedFragmentName(fragment)),
    selectionSet: copy(root.selectionSet),
  };
}

const indent = (text: string, spaces: number): string =>
  text
    .split('\n')
    .map(line => (line ? ' '.repeat(spaces) + line : line))
    .join('\n');

export function sharedFragmentsSource(copies: readonly FragmentDefinitionNode[]): string {
  const parts = copies.map(
    copy => `export const ${lowerFirst(copy.name.value.replace('sharedFragments_', ''))} = graphql\`
${indent(print(copy), 2)}
\`;
`,
  );
  return `// Written by \`yarn workspace @accounter/client mirror:fragments\` (mirror-shared-fragments.ts)
// from urql fragments of components that urql screens use too. Do not edit: change the urql
// fragment and run the command again.
import { graphql } from 'react-relay';

${parts.join('\n')}`;
}

export function mirrorSharedFragments(
  documents: Record<string, unknown>,
): FragmentDefinitionNode[] {
  return SHARED_FRAGMENTS.map(fragment => {
    const document = documents[`${fragment}FragmentDoc`] as DocumentNode | undefined;
    if (!document) {
      throw new Error(`Codegen exports no ${fragment}FragmentDoc: is the fragment still there?`);
    }
    return mirrorFragment(document, fragment);
  });
}

async function main(): Promise<void> {
  const [documents, prettier] = await Promise.all([
    import('./src/gql/graphql.js') as Promise<Record<string, unknown>>,
    import('prettier'),
  ]);
  const source = sharedFragmentsSource(mirrorSharedFragments(documents));
  const options = await prettier.resolveConfig(SHARED_FRAGMENTS_FILE);
  writeFileSync(
    SHARED_FRAGMENTS_FILE,
    await prettier.format(source, { ...options, filepath: SHARED_FRAGMENTS_FILE }),
  );
  console.log(`Wrote ${path.relative(process.cwd(), SHARED_FRAGMENTS_FILE)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
