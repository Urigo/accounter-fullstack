import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  Kind,
  print,
  type DirectiveNode,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type SelectionNode,
  type SelectionSetNode,
} from 'graphql';
import { PATH_KEYED_ALIAS, PATH_KEYED_LISTS } from './src/relay/path-keyed.js';

/**
 * Writes the Relay fragments of a charge's expanded details (`src/relay/all-charges/
 * charge-expansion.ts`) from the urql fragment that the shared section components read
 * (`ChargeExpansionFields`, `components/charges/charge-extended-info.tsx`).
 *
 * The All Charges screen fetches the details through Relay and hands them to those same
 * components, so it must select exactly the fields they read. Writing that selection a second time
 * by hand would drift with the first change to a section. So the urql fragment stays the one
 * place the fields are listed, this script copies them, and `charge-expansion.test.ts` fails when
 * the copy is out of date.
 *
 *     yarn workspace @accounter/client mirror:expansion
 *
 * What the copy changes, because Relay reads differently from urql:
 *
 * - urql hands a component the whole object with every nested fragment's fields on it, so nested
 *   fragment spreads become inline fragments here.
 * - Reading a deferred fragment suspends until it arrives, so everything deferred becomes a Relay
 *   fragment of its own (a "part"), read by its own component. That includes the inline fragments
 *   urql defers in place: they are moved into a fragment on the object they sit on.
 * - Relay files every object under its `id`. The few lists whose items carry an id that is not
 *   their own (`src/relay/path-keyed.ts`) get an extra aliased field that says so.
 */

/** A deferred piece of the details: a fragment the screen reads on its own. */
export type MirroredPart = {
  /** The urql fragment it copies, or `Deferred<Type>` for a part urql defers inline. */
  name: string;
  fragmentName: string;
  /** The part whose data holds this one's object; null when it is the charge's own fragment. */
  parent: string | null;
  /** Where that object is in the parent's data: the response keys from its root. */
  path: string[];
  fragment: FragmentDefinitionNode;
};

export type MirroredExpansion = {
  main: FragmentDefinitionNode;
  parts: MirroredPart[];
};

export const MAIN_FRAGMENT = 'ChargeExpansion_charge';
const ROOT = 'ChargeExpansionFields';

const isDefer = (directive: DirectiveNode): boolean => directive.name.value === 'defer';
const lowerFirst = (text: string): string => text[0]!.toLowerCase() + text.slice(1);
const name = (value: string) => ({ kind: Kind.NAME, value }) as const;

function fragmentNode(
  fragmentName: string,
  type: string,
  selectionSet: SelectionSetNode,
): FragmentDefinitionNode {
  return {
    kind: Kind.FRAGMENT_DEFINITION,
    name: name(fragmentName),
    typeCondition: { kind: Kind.NAMED_TYPE, name: name(type) },
    selectionSet,
  };
}

/** `relayKeyedByPath: __typename`: marks an object for the store to file by its place. */
const PATH_KEYED_FIELD: FieldNode = {
  kind: Kind.FIELD,
  alias: name(PATH_KEYED_ALIAS),
  name: name('__typename'),
};

function isPathKeyed(fieldNames: string[]): boolean {
  return PATH_KEYED_LISTS.some(
    list =>
      list.length <= fieldNames.length &&
      list.every((fieldName, index) => fieldNames.at(index - list.length) === fieldName),
  );
}

export function mirrorChargeExpansion(document: DocumentNode): MirroredExpansion {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  const root = fragments.get(ROOT);
  if (!root) {
    throw new Error(`The document does not define the ${ROOT} fragment.`);
  }

  const parts: MirroredPart[] = [];

  /**
   * Copies a selection for the part `owner` (null: the charge's own fragment). `path` is where the
   * selection sits in that part's data. While `splitDeferred` is on, a deferred spread or inline
   * fragment is cut out into a part of its own; inside a part cut from an inline fragment it is
   * off, so what urql defers a second time there simply arrives with that part.
   */
  const copy = (
    selectionSet: SelectionSetNode,
    owner: string | null,
    fieldPath: string[],
    splitDeferred: boolean,
    // The names of the fields that lead here from the charge, whatever part they are in.
    fieldNames: string[] = [],
  ): SelectionSetNode => ({
    kind: Kind.SELECTION_SET,
    selections: selectionSet.selections.map((selection): SelectionNode => {
      if (selection.kind === Kind.FIELD) {
        if (!selection.selectionSet) {
          return selection;
        }
        const key = selection.alias?.value ?? selection.name.value;
        const names = [...fieldNames, selection.name.value];
        const copied = copy(
          selection.selectionSet,
          owner,
          [...fieldPath, key],
          splitDeferred,
          names,
        );
        return {
          ...selection,
          selectionSet: isPathKeyed(names)
            ? { ...copied, selections: [PATH_KEYED_FIELD, ...copied.selections] }
            : copied,
        };
      }

      const isSpread = selection.kind === Kind.FRAGMENT_SPREAD;
      const target = isSpread ? fragments.get(selection.name.value) : selection;
      if (!target?.typeCondition) {
        throw new Error(
          isSpread
            ? `Fragment ${selection.name.value} is spread but not defined in the document.`
            : 'An inline fragment without a type cannot be copied.',
        );
      }
      const type = target.typeCondition.name.value;
      const directives = selection.directives ?? [];

      if (splitDeferred && directives.some(isDefer)) {
        const partName = isSpread ? selection.name.value : `Deferred${type}`;
        if (parts.some(part => part.name === partName)) {
          throw new Error(`Two deferred parts would both be named ${partName}.`);
        }
        const fragmentName = `ChargeExpansion${partName}_${lowerFirst(type)}`;
        // Reserved before the part's own selection is copied, so the parts keep document order.
        const part: MirroredPart = {
          name: partName,
          fragmentName,
          parent: owner,
          path: fieldPath,
          fragment: fragmentNode(fragmentName, type, target.selectionSet),
        };
        parts.push(part);
        part.fragment = fragmentNode(
          fragmentName,
          type,
          copy(target.selectionSet, partName, [], isSpread, fieldNames),
        );
        return {
          kind: Kind.FRAGMENT_SPREAD,
          name: name(fragmentName),
          directives: [{ kind: Kind.DIRECTIVE, name: name('defer') }],
        };
      }

      return {
        kind: Kind.INLINE_FRAGMENT,
        typeCondition: target.typeCondition,
        directives: directives.filter(directive => !isDefer(directive)),
        selectionSet: copy(target.selectionSet, owner, fieldPath, splitDeferred, fieldNames),
      };
    }),
  });

  const main = fragmentNode(MAIN_FRAGMENT, 'Charge', copy(root.selectionSet, null, [], true));
  return { main, parts };
}

const indent = (text: string, spaces: number): string =>
  text
    .split('\n')
    .map(line => (line ? ' '.repeat(spaces) + line : line))
    .join('\n');

/** The source of `charge-expansion.ts`, before formatting. */
export function chargeExpansionSource({ main, parts }: MirroredExpansion): string {
  return `// Written by \`yarn workspace @accounter/client mirror:expansion\` (mirror-charge-expansion.ts)
// from the \`ChargeExpansionFields\` fragment of components/charges/charge-extended-info.tsx.
// Do not edit: change the fields there and run the command again.
import { graphql } from 'react-relay';
import type { GraphQLTaggedNode } from 'relay-runtime';

/**
 * A deferred piece of a charge's details. Reading one suspends until the server has sent it, so
 * each is read by a component of its own (\`charge-expansion-panel.tsx\`).
 */
export type ChargeExpansionPart = {
  name: string;
  /** The part whose data holds this one's object; null when that is the charge's own fragment. */
  parent: string | null;
  /** Where that object is in the parent's data. */
  path: readonly string[];
  fragment: GraphQLTaggedNode;
};

/** The details of one charge. */
export const chargeExpansionQuery = graphql\`
  query ChargeExpansionQuery($id: ID!) {
    node(id: $id) {
      # An alias, as Relay asks for a fragment on Charge under a field that returns any Node.
      ...${MAIN_FRAGMENT} @alias(as: "charge")
    }
  }
\`;

/** The details of several charges in one request, for when every row is expanded. */
export const chargeExpansionBatchQuery = graphql\`
  query ChargeExpansionBatchQuery($ids: [ID!]!) {
    nodes(ids: $ids) {
      id
      ...${MAIN_FRAGMENT} @alias(as: "charge")
    }
  }
\`;

/** What shows as soon as the details load; every section is a deferred part. */
export const chargeExpansionFragment = graphql\`
${indent(print(main), 2)}
\`;

export const chargeExpansionParts: readonly ChargeExpansionPart[] = [
${parts
  .map(
    part => `  {
    name: ${JSON.stringify(part.name)},
    parent: ${JSON.stringify(part.parent)},
    path: ${JSON.stringify(part.path)},
    fragment: graphql\`
${indent(print(part.fragment), 6)}
    \`,
  },`,
  )
  .join('\n')}
];
`;
}

export const CHARGE_EXPANSION_FILE = path.join(
  import.meta.dirname,
  'src/relay/all-charges/charge-expansion.ts',
);

async function main(): Promise<void> {
  const [{ ChargeExpansionFieldsFragmentDoc }, prettier] = await Promise.all([
    import('./src/gql/graphql.js'),
    import('prettier'),
  ]);
  const source = chargeExpansionSource(
    mirrorChargeExpansion(ChargeExpansionFieldsFragmentDoc as unknown as DocumentNode),
  );
  const options = await prettier.resolveConfig(CHARGE_EXPANSION_FILE);
  writeFileSync(
    CHARGE_EXPANSION_FILE,
    await prettier.format(source, { ...options, filepath: CHARGE_EXPANSION_FILE }),
  );
  console.log(`Wrote ${path.relative(process.cwd(), CHARGE_EXPANSION_FILE)}`);
}

// Run as a command, not imported (by the test that checks the copy is up to date).
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await main();
}
