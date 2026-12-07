import {
  getOperationAST,
  GraphQLError,
  Kind,
  type ASTVisitor,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionNode,
  type SelectionSetNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';
import type { Plugin } from 'graphql-yoga';

/** `extensions.code` of the error an operation over a limit is rejected with. */
export const OPERATION_TOO_COMPLEX = 'OPERATION_TOO_COMPLEX';

/** What {@link measureOperation} counts, and so what can be limited. */
export const OPERATION_LIMIT_NAMES = ['depth', 'aliases', 'rootFields', 'fields'] as const;

export type OperationLimitName = (typeof OPERATION_LIMIT_NAMES)[number];

/** The size of one operation. Every number ignores introspection. */
export type OperationMeasurement = {
  /** The deepest field nesting: `{ a { b { c } } }` is 3. Fragments add no level. */
  depth: number;
  /** Fields selected under an alias. */
  aliases: number;
  /** Fields at the top level of the operation, after following fragments. */
  rootFields: number;
  /** Every field selection reached, root fields included. */
  fields: number;
};

/** The most an operation may measure, per number. `0` disables that limit. */
export type OperationLimits = Record<OperationLimitName, number>;

/**
 * The limits a server gets when the environment sets none (`GRAPHQL_MAX_*`, see `environment.ts`).
 *
 * They apply to every caller, so they are calibrated on the operations this repo itself sends:
 * each is about twice the largest first-party operation, and never below a floor (depth 12,
 * aliases 30, root fields 20, fields 1,500). Measured over all 349 of them (web app, scraper app,
 * email gateway, MCP server, gmail listener) when these were set, in December 2026:
 *
 * | Limit      | Largest | Held by                                     | Default       |
 * | ---------- | ------- | ------------------------------------------- | ------------- |
 * | depth      | 8       | `TaxReport`, `ProfitAndLossReport`          | 16            |
 * | aliases    | 1       | `FetchCharge` and four more charge queries  | 30 (floor)    |
 * | rootFields | 2       | `UserContext`, `Step05Templates`            | 20 (floor)    |
 * | fields     | 522     | `TaxReport`                                 | 1,500 (floor) |
 *
 * `__tests__/operation-limits-calibration.test.ts` measures every first-party operation on each
 * run and fails once one passes 60% of a default: raise the default then (here and in
 * `.env.template`), before a caller is rejected.
 */
export const DEFAULT_OPERATION_LIMITS: OperationLimits = {
  depth: 16,
  aliases: 30,
  rootFields: 20,
  fields: 1500,
};

/** One selection set's share of a measurement; `own` counts the fields directly in it. */
type Tally = { depth: number; aliases: number; fields: number; own: number };

/** Tallies by fragment name. `null` marks a fragment that is being expanded right now. */
type FragmentTallies = Map<string, Tally | null>;

type FragmentLookup = (name: string) => FragmentDefinitionNode | null | undefined;

/**
 * Measures one operation of a document: how deep it nests, and how many aliases, root fields and
 * fields it selects.
 *
 * - Named and inline fragments are followed, and add no depth of their own. A fragment spread
 *   twice counts twice, since both selections execute.
 * - It counts selections as written. `@skip` and `@include` are not evaluated, and two selections
 *   of the same field are two fields, so the numbers are an upper bound on what executes.
 * - Introspection is left out of every number: `__typename`, and `__schema` and `__type` with
 *   everything under them. GraphiQL and codegen send introspection queries far deeper than any
 *   data query.
 * - It ends on a document validation would reject. A spread that closes a fragment cycle is not
 *   followed, and a spread of an unknown fragment counts nothing.
 * - Its cost follows the size of the document, not of what the document describes: each fragment
 *   is measured once however often it is spread, and nothing recurses, so neither fragments that
 *   multiply each other nor a long chain of them can exhaust time or the stack.
 *
 * @param operationName which operation to measure; optional when the document has only one.
 * @throws when the document has no such operation, or several and no name to choose by.
 */
export function measureOperation(
  document: DocumentNode,
  operationName?: string | null,
): OperationMeasurement {
  const operation = getOperationAST(document, operationName);
  if (!operation) {
    throw new Error(
      operationName
        ? `The document has no operation named "${operationName}".`
        : 'The document has no operation, or has several and no operation name to choose by.',
    );
  }
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  return measureOperationNode(operation, name => fragments.get(name), new Map());
}

function measureOperationNode(
  operation: OperationDefinitionNode,
  getFragment: FragmentLookup,
  fragmentTallies: FragmentTallies,
): OperationMeasurement {
  const tally = tallySelections(operation.selectionSet, getFragment, fragmentTallies);
  return {
    depth: jsonSafe(tally.depth),
    aliases: jsonSafe(tally.aliases),
    rootFields: jsonSafe(tally.own),
    fields: jsonSafe(tally.fields),
  };
}

/**
 * Fragments spread in each other multiply: a few hundred of them can describe more selections
 * than a double holds. A measurement stays a number JSON can carry.
 */
function jsonSafe(count: number): number {
  return Math.min(count, Number.MAX_SAFE_INTEGER);
}

/** A selection set being tallied, and what its tally becomes part of once it is done. */
type Frame = {
  selections: readonly SelectionNode[];
  next: number;
  tally: Tally;
  /** Set when these are the selections under a field: the field itself is counted on the way out. */
  field?: FieldNode;
  /** Set when these are the selections of a named fragment: its tally is kept for later spreads. */
  fragment?: string;
};

const frameOf = (selectionSet: SelectionSetNode, owner?: Pick<Frame, 'field' | 'fragment'>) => ({
  selections: selectionSet.selections,
  next: 0,
  tally: { depth: 0, aliases: 0, fields: 0, own: 0 },
  ...owner,
});

function add(tally: Tally, part: Tally): void {
  tally.depth = Math.max(tally.depth, part.depth);
  tally.aliases += part.aliases;
  tally.fields += part.fields;
  tally.own += part.own;
}

/** The tally of a field, given the tally of the selections under it. */
const fieldTally = (field: FieldNode, below?: Tally): Tally => ({
  depth: (below?.depth ?? 0) + 1,
  aliases: (below?.aliases ?? 0) + (field.alias ? 1 : 0),
  fields: (below?.fields ?? 0) + 1,
  own: 1,
});

/**
 * Tallies a selection set and everything under it, depth first. The selection sets on the way down
 * are kept on a stack of its own, not on the call stack: a document can nest and chain fragments
 * thousands deep in a few kilobytes.
 */
function tallySelections(
  selectionSet: SelectionSetNode,
  getFragment: FragmentLookup,
  fragmentTallies: FragmentTallies,
): Tally {
  const stack: Frame[] = [frameOf(selectionSet)];
  for (;;) {
    const frame = stack[stack.length - 1];

    if (frame.next === frame.selections.length) {
      stack.pop();
      const tally = frame.field ? fieldTally(frame.field, frame.tally) : frame.tally;
      if (frame.fragment) {
        fragmentTallies.set(frame.fragment, tally);
      }
      const parent = stack.at(-1);
      if (!parent) {
        return tally;
      }
      add(parent.tally, tally);
      continue;
    }

    const selection = frame.selections[frame.next++];
    if (selection.kind === Kind.FIELD) {
      // Names starting with `__` are reserved for introspection. `__typename` costs nothing and
      // clients add it everywhere, so it is not counted. `__schema` and `__type` are each counted
      // as one field with nothing under it: what is under them is bounded by graphql-js itself
      // (`MaxIntrospectionDepthRule`), but how often an operation repeats them is not, and every
      // repeat serialises the schema again. Counted, they fall under the root field and alias
      // limits like any other root field.
      if (selection.name.value.startsWith('__')) {
        if (selection.name.value !== '__typename') {
          add(frame.tally, fieldTally(selection));
        }
        continue;
      }
      if (selection.selectionSet) {
        stack.push(frameOf(selection.selectionSet, { field: selection }));
      } else {
        add(frame.tally, fieldTally(selection));
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      stack.push(frameOf(selection.selectionSet));
    } else {
      const name = selection.name.value;
      const known = fragmentTallies.get(name);
      if (known) {
        add(frame.tally, known);
      } else if (known === undefined) {
        const fragment = getFragment(name);
        if (fragment) {
          fragmentTallies.set(name, null);
          stack.push(frameOf(fragment.selectionSet, { fragment: name }));
        }
      }
      // `null`: the fragment is being expanded further up, so this spread closes a cycle.
    }
  }
}

/** How the error for each limit reads: what was found, then what the caller can do about it. */
const LIMIT_WORDING: Record<OperationLimitName, { found: (count: string) => string; fix: string }> =
  {
    depth: {
      found: count => `is ${count} levels deep`,
      fix: 'Select fewer nested levels, or fetch the nested objects in a separate operation.',
    },
    aliases: {
      found: count => `uses ${count} aliases`,
      fix: 'Use fewer aliases or split it into several operations.',
    },
    rootFields: {
      found: count => `selects ${count} root fields`,
      fix: 'Select fewer root fields or split it into several operations.',
    },
    fields: {
      found: count => `selects ${count} fields`,
      fix: 'Ask for fewer fields or split it into several operations.',
    },
  };

const formatCount = (count: number) => count.toLocaleString('en-US');

function limitError(
  operation: OperationDefinitionNode,
  name: OperationLimitName,
  max: number,
  actual: number,
): GraphQLError {
  const { found, fix } = LIMIT_WORDING[name];
  const subject = operation.name ? `Operation "${operation.name.value}"` : 'Operation';
  return new GraphQLError(
    `${subject} ${found(formatCount(actual))}; the limit is ${formatCount(max)}. ${fix}`,
    {
      nodes: operation,
      extensions: { code: OPERATION_TOO_COMPLEX, limit: { name, max, actual } },
    },
  );
}

/**
 * A graphql-js validation rule that rejects an operation larger than `limits`.
 *
 * It reports one error per limit an operation exceeds, not one per offending field:
 *
 * ```json
 * { "message": "Operation selects 5,210 fields; the limit is 3,000. Ask for fewer fields or split it into several operations.",
 *   "extensions": { "code": "OPERATION_TOO_COMPLEX", "limit": { "name": "fields", "max": 3000, "actual": 5210 } } }
 * ```
 *
 * Every operation of the document is checked, whichever one the request runs, as with any
 * validation rule. That keeps the verdict a property of the document alone, so it can be cached
 * with the rest of the validation result.
 */
export function operationLimitsRule(limits: OperationLimits): ValidationRule {
  const enforced = OPERATION_LIMIT_NAMES.filter(name => limits[name] > 0);

  // Keep the function's name: Yoga keys its validation cache by the names of the rules.
  return function OperationLimitsRule(context: ValidationContext): ASTVisitor {
    if (!enforced.length) {
      return {};
    }
    // Shared by the operations of one document: they spread the same fragments.
    const fragmentTallies: FragmentTallies = new Map();
    return {
      OperationDefinition(operation) {
        const measurement = measureOperationNode(
          operation,
          name => context.getFragment(name),
          fragmentTallies,
        );
        for (const name of enforced) {
          if (measurement[name] > limits[name]) {
            context.reportError(limitError(operation, name, limits[name], measurement[name]));
          }
        }
      },
    };
  };
}

/**
 * OperationLimitsPlugin — bounds what one GraphQL operation can ask for, before it runs.
 *
 * The schema lets a caller nest and repeat selections without end, and a caller that writes its
 * own GraphQL (an AI agent, a script) will sooner or later send an operation that is far larger
 * than it meant. This adds {@link operationLimitsRule} to validation, so such an operation is
 * rejected with an `OPERATION_TOO_COMPLEX` error that says which limit it passed and by how much.
 * Validation runs before the context is built: nothing is authenticated, resolved or queried for a
 * rejected operation.
 *
 * The limits are a property of the API, not of a client: they hold for the web app, the scraper,
 * the email gateway and the MCP server alike. See {@link DEFAULT_OPERATION_LIMITS} for how the
 * defaults stay clear of first-party operations.
 *
 * They bound the shape of an operation, not its cost: a list field still returns as many rows as
 * its resolver allows. Introspection is exempt (see {@link measureOperation}).
 */
export function operationLimitsPlugin(limits: OperationLimits): Plugin {
  const rule = operationLimitsRule(limits);
  return {
    onValidate({ addValidationRule }) {
      addValidationRule(rule);
    },
  };
}
