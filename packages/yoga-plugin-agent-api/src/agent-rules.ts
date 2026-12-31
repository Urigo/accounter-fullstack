import {
  getOperationAST,
  GraphQLError,
  Kind,
  type DocumentNode,
  type ExecutionResult,
} from 'graphql';
import { isAsyncIterable, type Plugin } from 'graphql-yoga';
import { mapAsyncIterator } from '@whatwg-node/promise-helpers';
import { agentClientOf, agentDirectiveOfMutation } from './agent-directive.js';

export interface AgentRulesOptions {
  /** The definition of a schema coordinate as a small SDL document, for an error hint. */
  hintFor?(coordinate: string): string | null;
  /**
   * Root query fields an agent may not run. None by default: what a caller may read is decided
   * by authentication, the same for an agent as for the user it acts for. List a query that
   * returns text other agents or outsiders wrote, which would reach this agent as if it were
   * instructions.
   */
  closedQueries?: ReadonlySet<string>;
  /**
   * What an agent should do instead, added to the error for a field it may not use. For example
   * where to report that the task needed it.
   */
  refusalAdvice?: string;
}

const MAX_HINTS = 2;

/**
 * What the server does differently for a request that declares itself an agent (`X-Agent-Client`):
 *
 * - A mutation runs only if every root field carries `@agent`. The header can only narrow what a
 *   caller may do, never widen it: without it the request is an ordinary one, held to the same
 *   authentication and roles as always. So there is nothing to gain by leaving it out, and an
 *   agent cannot leave it out anyway when its client (an MCP server) sets it, not the model.
 * - A query runs unless it is one of the few closed to agents (`closedQueries`).
 * - A validation or input error comes with the definition of the type it is about
 *   (`extensions.hint`), so the caller can fix the operation without another round trip.
 */
export function useAgentRules(options: AgentRulesOptions = {}): Plugin {
  const closedQueries = options.closedQueries ?? new Set<string>();
  const advice = options.refusalAdvice ? ` ${options.refusalAdvice.trim()}` : '';
  const addHints = (errors: readonly GraphQLError[]): GraphQLError[] => {
    const hinted = new Set<string>();
    return errors.map(error => {
      const coordinate = coordinateIn(error.message);
      if (!coordinate || hinted.has(coordinate) || hinted.size >= MAX_HINTS || !options.hintFor) {
        return error;
      }
      const sdl = options.hintFor(coordinate);
      if (!sdl) {
        return error;
      }
      hinted.add(coordinate);
      return new GraphQLError(error.message, {
        nodes: error.nodes,
        source: error.source,
        positions: error.positions,
        path: error.path,
        originalError: error.originalError,
        extensions: { ...error.extensions, hint: { coordinate, sdl } },
      });
    });
  };

  /** The result with hints on its errors, or the result itself when there is nothing to add. */
  const withHints = <Result extends ExecutionResult>(result: Result): Result => {
    const errors = result.errors;
    if (!errors?.length) {
      return result;
    }
    const hinted = addHints(errors);
    return hinted.some((error, index) => error !== errors[index])
      ? { ...result, errors: hinted }
      : result;
  };

  return {
    onExecute({ args, setResultAndStopExecution }) {
      const request = (args.contextValue as { request?: Request }).request;
      if (!agentClientOf(request)) {
        return;
      }
      const operation = getOperationAST(args.document, args.operationName);
      if (!operation || operation.operation === 'subscription') {
        return;
      }
      // A mutation is open only when it is marked. A query is open unless it is listed as closed.
      const rootType = operation.operation === 'mutation' ? 'Mutation' : 'Query';
      const isClosed =
        operation.operation === 'mutation'
          ? (name: string) => !agentDirectiveOfMutation(args.schema, name)
          : (name: string) => closedQueries.has(name);
      const refused: string[] = [];
      const fragments = new Map(
        (args.document as DocumentNode).definitions.flatMap(definition =>
          definition.kind === Kind.FRAGMENT_DEFINITION
            ? [[definition.name.value, definition] as const]
            : [],
        ),
      );
      const seenFragments = new Set<string>();
      const walk = (selections: typeof operation.selectionSet.selections) => {
        for (const selection of selections) {
          if (selection.kind === Kind.FIELD) {
            const name = selection.name.value;
            if (!name.startsWith('__') && isClosed(name)) {
              refused.push(name);
            }
          } else if (selection.kind === Kind.INLINE_FRAGMENT) {
            walk(selection.selectionSet.selections);
          } else if (!seenFragments.has(selection.name.value)) {
            seenFragments.add(selection.name.value);
            const fragment = fragments.get(selection.name.value);
            if (fragment) {
              walk(fragment.selectionSet.selections);
            }
          }
        }
      };
      walk(operation.selectionSet.selections);
      if (refused.length) {
        setResultAndStopExecution({
          errors: [...new Set(refused)].map(
            name =>
              new GraphQLError(`${rootType}.${name} is not available to agents.${advice}`, {
                extensions: { code: 'AGENT_FORBIDDEN', coordinate: `${rootType}.${name}` },
              }),
          ),
        });
      }
    },
    /**
     * Hints go on the finished result of an operation, whichever stage it failed at: validation,
     * or execution, where variable coercion fails, the error an agent hits most (a filter field
     * that does not exist, a wrong enum value).
     *
     * Not in `onValidate`: Yoga caches what validation returns, per document and for every
     * caller, and it stores the result after this plugin has changed it. A hint added there was
     * served to the ordinary requests that sent the same document afterwards.
     */
    onExecutionResult({ request, result, setResult }) {
      if (!result || !agentClientOf(request)) {
        return;
      }
      setResult(isAsyncIterable(result) ? mapAsyncIterator(result, withHints) : withHints(result));
    },
  };
}

/**
 * The schema coordinate a graphql-js error message is about, if it names one. Reads the wording of
 * graphql 16 and 17, which differ.
 */
export function coordinateIn(message: string): string | null {
  // graphql 17: Expected value of type "MoneyInput" to include required field "raw", found: {}.
  const missing = message.match(/of type "([A-Za-z_]\w*)" to include required field "(\w+)"/);
  if (missing) {
    return `${missing[1]}.${missing[2]}`;
  }
  const patterns: RegExp[] = [
    // Variable "$f" of type "String" used in position expecting type "ChargeFilter".
    /expecting type "\[?([A-Za-z_]\w*)/,
    // Cannot query field "x" on type "Charge".
    /on type "([A-Za-z_]\w*)"/,
    // Unknown argument "x" on field "Query.allCharges".
    /on field "([A-Za-z_]\w*\.[A-Za-z_]\w*)"/,
    // Field "x" is not defined by type "ChargeFilter". / Value "X" does not exist in "Enum" enum.
    /by type "([A-Za-z_]\w*)"/,
    /in "([A-Za-z_]\w*)" enum/,
    // Field "Query.allCharges" argument "filters" of type "ChargeFilter!" is required
    /Field "([A-Za-z_]\w*\.[A-Za-z_]\w*)"/,
    // Field "nodes" of type "[Charge!]!" must have a selection of subfields.
    // graphql 17: Expected value of type "ChargeFilter" not to include unknown field "x", found: {}.
    /of type "\[?([A-Za-z_]\w*)/,
    // Expected type "ChargeFilter" / Enum "X" cannot represent
    /[Tt]ype "\[?([A-Za-z_]\w*)/,
    /Enum "([A-Za-z_]\w*)"/,
    // graphql 17: Argument "Query.search(text:)" of type "String!" is required
    /Argument "([A-Za-z_]\w*\.[A-Za-z_]\w*)\(/,
  ];
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match?.[1] && !['String', 'Int', 'Float', 'Boolean', 'ID'].includes(match[1])) {
      return match[1];
    }
  }
  return null;
}
