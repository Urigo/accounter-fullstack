import {
  getOperationAST,
  GraphQLError,
  type ExecutionArgs,
  type ExecutionResult,
  type GraphQLSchema,
} from 'graphql';
import { isAsyncIterable, type Plugin } from 'graphql-yoga';
import { mapAsyncIterator } from '@whatwg-node/promise-helpers';
import { agentAccess, type AgentAccessOptions } from './agent-access.js';
import { agentClientOf } from './agent-directive.js';
import type { FieldVisibility } from './schema-search/graph.js';
import { selectedFields } from './selected-fields.js';

export interface AgentRulesOptions extends AgentAccessOptions {
  /** The definition of a schema coordinate as a small SDL document, for an error hint. */
  hintFor?(coordinate: string): string | null;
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
 * - An operation that selects a field closed to agents (`closedFields`) does not run, whatever it
 *   gets to the field through. All of it is refused, before anything runs: a mutation is not
 *   applied and then reported as failed for what it was asked to return.
 * - A validation or input error comes with the definition of the type it is about
 *   (`extensions.hint`), so the caller can fix the operation without another round trip.
 */
export function useAgentRules(options: AgentRulesOptions = {}): Plugin {
  const advice = options.refusalAdvice ? ` ${options.refusalAdvice.trim()}` : '';
  /** What is open to agents, worked out once for each schema the server executes. */
  const accessBySchema = new WeakMap<GraphQLSchema, FieldVisibility>();
  const accessTo = (schema: GraphQLSchema): FieldVisibility => {
    let access = accessBySchema.get(schema);
    if (!access) {
      access = agentAccess(schema, options);
      accessBySchema.set(schema, access);
    }
    return access;
  };

  /** Stops an agent's operation when it selects what is closed, with an error for each field. */
  const refuse = ({
    args,
    setResultAndStopExecution,
  }: {
    args: ExecutionArgs;
    setResultAndStopExecution(result: ExecutionResult): void;
  }): void => {
    const request = (args.contextValue as { request?: Request }).request;
    if (!agentClientOf(request)) {
      return;
    }
    const operation = getOperationAST(args.document, args.operationName);
    if (!operation) {
      return;
    }
    const isOpen = accessTo(args.schema);
    const rootTypeName = args.schema.getRootType(operation.operation)?.name;
    const errors = selectedFields(args.schema, args.document, operation)
      .filter(field => !isOpen(field))
      .map(({ typeName, fieldName }) => {
        const coordinate = `${typeName}.${fieldName}`;
        // Without a root field there may be nothing left to send. Any other can be left out.
        const remedy =
          typeName === rootTypeName
            ? ''
            : ' Nothing was run: leave the field out and send the operation again.';
        return new GraphQLError(`${coordinate} is not available to agents.${remedy}${advice}`, {
          extensions: { code: 'AGENT_FORBIDDEN', coordinate },
        });
      });
    if (errors.length) {
      setResultAndStopExecution({ errors });
    }
  };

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
    onExecute: refuse,
    onSubscribe: refuse,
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
