import {
  GraphQLError,
  Kind,
  parse,
  print,
  visit,
  type DocumentNode,
  type FieldNode,
  type OperationDefinitionNode,
  type VariableDefinitionNode,
} from 'graphql';
import { ToolInputError } from '../errors/taxonomy.js';

/**
 * Reading and rewriting the GraphQL documents an agent sends.
 *
 * The adapter parses a document for three things only, all of them about which tool it came
 * through: that it holds one operation, that the operation is the kind the tool is for (a read
 * tool that could run a mutation would make its `readOnlyHint` a lie), and to add `@dryRun` or
 * `@atomic` when the caller asked for them. Whether the operation is valid, allowed or too large
 * is the GraphQL server's decision, made against the real schema.
 */

export type OperationKind = 'query' | 'mutation';

export interface ReadOperation {
  document: DocumentNode;
  operation: OperationDefinitionNode;
  kind: OperationKind;
  name: string | null;
  /** Names of the fields selected at the root, without aliases, in document order. */
  rootFields: string[];
}

const OTHER_TOOL: Record<OperationKind, string> = {
  query: 'accounter_mutate',
  mutation: 'accounter_query',
};

/** Parses a document and checks it holds exactly one operation of the expected kind. */
export function readOperation(source: string, expected: OperationKind): ReadOperation {
  let document: DocumentNode;
  try {
    document = parse(source, { noLocation: false });
  } catch (error) {
    const syntax = error instanceof GraphQLError ? error : null;
    const where = syntax?.locations?.[0];
    throw new ToolInputError(
      `The operation is not valid GraphQL: ${syntax?.message ?? String(error)}` +
        (where ? ` (line ${where.line}, column ${where.column})` : ''),
    );
  }

  const operations = document.definitions.filter(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === Kind.OPERATION_DEFINITION,
  );
  if (operations.length !== 1) {
    throw new ToolInputError(
      operations.length === 0
        ? 'The document has no operation. Send one query or mutation, with any fragments it uses.'
        : `The document has ${operations.length} operations. Send one per call; to do several things at once, select several root fields in one operation.`,
    );
  }
  const operation = operations[0]!;
  if (operation.operation !== expected) {
    throw new ToolInputError(
      operation.operation === 'subscription'
        ? 'Subscriptions are not supported.'
        : `This is a ${operation.operation}, and this tool runs ${expected === 'query' ? 'queries' : 'mutations'} only. Use ${OTHER_TOOL[expected]}.`,
    );
  }

  return {
    document,
    operation,
    kind: expected,
    name: operation.name?.value ?? null,
    rootFields: rootFieldNodes(document, operation).map(field => field.name.value),
  };
}

/** The operation's root field nodes, following fragments. */
function rootFieldNodes(document: DocumentNode, operation: OperationDefinitionNode): FieldNode[] {
  const fields: FieldNode[] = [];
  const seen = new Set<string>();
  const walk = (selections: OperationDefinitionNode['selectionSet']['selections']) => {
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        fields.push(selection);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet.selections);
      } else if (!seen.has(selection.name.value)) {
        seen.add(selection.name.value);
        for (const definition of document.definitions) {
          if (
            definition.kind === Kind.FRAGMENT_DEFINITION &&
            definition.name.value === selection.name.value
          ) {
            walk(definition.selectionSet.selections);
          }
        }
      }
    }
  };
  walk(operation.selectionSet.selections);
  return fields;
}

/** The document as text, with the given directives added to its operation (once each). */
export function printWithDirectives(
  read: Pick<ReadOperation, 'document'>,
  directives: readonly string[],
): string {
  if (!directives.length) {
    return print(read.document);
  }
  return print(
    visit(read.document, {
      [Kind.OPERATION_DEFINITION]: node => {
        const present = new Set(node.directives?.map(directive => directive.name.value));
        return {
          ...node,
          directives: [
            ...(node.directives ?? []),
            ...[...new Set(directives)]
              .filter(name => !present.has(name))
              .map(name => ({
                kind: Kind.DIRECTIVE as const,
                name: { kind: Kind.NAME as const, value: name },
              })),
          ],
        };
      },
    }),
  );
}

export interface CombinedOperation {
  /** One operation that runs the original once per entry. */
  document: DocumentNode;
  variables: Record<string, unknown>;
  /** For each entry, the response keys of its root fields, and the key each had originally. */
  keys: Array<Array<{ key: string; original: string }>>;
}

/**
 * Turns "run this operation once for each of these variable sets" into a single operation, so a
 * batch is one request (and, with `@atomic`, one transaction) instead of one call per item.
 *
 * Entry `n` (counted from 1, as a person counts rows) gets a copy of the root fields under the
 * aliases `e<n>_<key>`, and every variable an entry sets is renamed `<name>_<n>` in that copy.
 * Variables no entry sets stay shared.
 */
export function combineEach(
  read: ReadOperation,
  entries: ReadonlyArray<Record<string, unknown>>,
  shared: Record<string, unknown>,
): CombinedOperation {
  const { operation, document } = read;
  const perEntry = new Set(entries.flatMap(entry => Object.keys(entry)));
  const definitions = new Map<string, VariableDefinitionNode>(
    (operation.variableDefinitions ?? []).map(definition => [
      definition.variable.name.value,
      definition,
    ]),
  );
  for (const name of perEntry) {
    if (!definitions.has(name)) {
      throw new ToolInputError(
        `"each" sets "${name}", which the operation does not declare as a variable ($${name}).`,
      );
    }
    if (Object.hasOwn(shared, name)) {
      throw new ToolInputError(
        `"${name}" is set both in "variables" and in "each". Set a variable in one place.`,
      );
    }
  }
  if (operation.selectionSet.selections.some(selection => selection.kind !== Kind.FIELD)) {
    throw new ToolInputError(
      'With "each", the operation must select fields directly at its root (no fragment there).',
    );
  }
  // A fragment is shared by every copy, so it cannot refer to a variable that differs per entry.
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      visit(definition, {
        [Kind.VARIABLE]: node => {
          if (perEntry.has(node.name.value)) {
            throw new ToolInputError(
              `With "each", fragment ${definition.name.value} cannot use $${node.name.value}, because "each" sets it per entry. Use the variable in the operation itself.`,
            );
          }
        },
      });
    }
  }

  const variables: Record<string, unknown> = { ...shared };
  const variableDefinitions: VariableDefinitionNode[] = [...definitions.values()].filter(
    definition => !perEntry.has(definition.variable.name.value),
  );
  const selections: FieldNode[] = [];
  const keys: CombinedOperation['keys'] = [];

  for (const [index, entry] of entries.entries()) {
    const number = index + 1;
    const rename = (name: string) => `${name}_${number}`;
    for (const name of perEntry) {
      const definition = definitions.get(name)!;
      variableDefinitions.push({
        ...definition,
        variable: {
          ...definition.variable,
          name: { kind: Kind.NAME, value: rename(name) },
        },
      });
      if (Object.hasOwn(entry, name)) {
        variables[rename(name)] = entry[name];
      }
    }
    const entryKeys: CombinedOperation['keys'][number] = [];
    for (const selection of operation.selectionSet.selections as readonly FieldNode[]) {
      const original = selection.alias?.value ?? selection.name.value;
      const key = `e${number}_${original}`;
      entryKeys.push({ key, original });
      const renamed = visit(selection, {
        [Kind.VARIABLE]: node =>
          perEntry.has(node.name.value)
            ? { ...node, name: { kind: Kind.NAME, value: rename(node.name.value) } }
            : undefined,
      }) as FieldNode;
      selections.push({ ...renamed, alias: { kind: Kind.NAME, value: key } });
    }
    keys.push(entryKeys);
  }

  return {
    document: {
      ...document,
      definitions: document.definitions.map(definition =>
        definition === operation
          ? {
              ...operation,
              variableDefinitions,
              selectionSet: { ...operation.selectionSet, selections },
            }
          : definition,
      ),
    },
    variables,
    keys,
  };
}

/** What one run of an operation adds to a combined document. */
export interface OperationWeight {
  /** Fields at the root of the operation. */
  rootFields: number;
  /** Fields selected under an alias, anywhere in it. */
  aliases: number;
  /** Every field selection, fragments followed. `__typename` is not counted. */
  fields: number;
}

/**
 * The size of an operation in the terms the GraphQL server limits (see the server's
 * `useOperationLimits` of `@accounter/yoga-plugin-agent-api`), so a batch can be split into requests that each fit instead of
 * being refused whole.
 */
export function weighOperation(read: ReadOperation): OperationWeight {
  const fragments = new Map(
    read.document.definitions.flatMap(definition =>
      definition.kind === Kind.FRAGMENT_DEFINITION
        ? [[definition.name.value, definition] as const]
        : [],
    ),
  );
  const open = new Set<string>();
  const tally = (
    selections: OperationDefinitionNode['selectionSet']['selections'],
  ): { aliases: number; fields: number } => {
    let aliases = 0;
    let fields = 0;
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        if (selection.name.value.startsWith('__')) {
          continue;
        }
        fields += 1;
        aliases += selection.alias ? 1 : 0;
        if (selection.selectionSet) {
          const inner = tally(selection.selectionSet.selections);
          aliases += inner.aliases;
          fields += inner.fields;
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        const inner = tally(selection.selectionSet.selections);
        aliases += inner.aliases;
        fields += inner.fields;
      } else {
        const fragment = fragments.get(selection.name.value);
        if (fragment && !open.has(fragment.name.value)) {
          open.add(fragment.name.value);
          const inner = tally(fragment.selectionSet.selections);
          open.delete(fragment.name.value);
          aliases += inner.aliases;
          fields += inner.fields;
        }
      }
    }
    return { aliases, fields };
  };
  return {
    rootFields: read.rootFields.length,
    ...tally(read.operation.selectionSet.selections),
  };
}

/** The limits a server applies when its environment sets none (`GRAPHQL_MAX_*`). */
export const DEFAULT_SERVER_LIMITS = { rootFields: 20, aliases: 30, fields: 1500 } as const;

/**
 * How many entries of an `each` fit one request. Every root field of every entry gets an alias in
 * the combined operation, so the alias limit counts too.
 */
export function entriesPerRequest(
  weight: OperationWeight,
  limits: { rootFields: number; aliases: number; fields: number } = DEFAULT_SERVER_LIMITS,
): number {
  const rootFields = Math.max(weight.rootFields, 1);
  // Counted high on purpose: a root field that already had an alias is in both numbers.
  const aliases = rootFields + weight.aliases;
  return Math.max(
    1,
    Math.min(
      Math.floor(limits.rootFields / rootFields),
      Math.floor(limits.aliases / aliases),
      Math.floor(limits.fields / Math.max(weight.fields, 1)),
    ),
  );
}
