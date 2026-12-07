import {
  getNamedType,
  getOperationAST,
  GraphQLError,
  isAbstractType,
  Kind,
  type DocumentNode,
  type ExecutionResult,
  type FieldNode,
  type GraphQLSchema,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { isAsyncIterable, type Plugin } from 'graphql-yoga';

/** How a mutation operation asked to be run. */
export type TransactionMode = 'dryRun' | 'atomic';

/** Reported under `extensions.transaction` of the response. */
export interface TransactionReport {
  mode: TransactionMode;
  /** Whether the operation's database changes were saved. Always false for a dry run. */
  committed: boolean;
  /** For an atomic operation that was rolled back: what failed. */
  failed?: string[];
}

export interface TransactionalMutationsOptions<Context> {
  /**
   * Runs `fn` inside one database transaction that covers everything the operation's resolvers
   * do. It must commit when `fn` resolves and roll back when it throws, rethrowing the error.
   */
  runInTransaction(context: Context, fn: () => Promise<void>): Promise<void>;
  /**
   * Why a root mutation field cannot run inside such a transaction (it has effects a rollback
   * cannot undo), or null when it can. The reason is shown to the caller.
   */
  refusal(schema: GraphQLSchema, fieldName: string): string | null;
  /** Object types that mean "this field failed" when a mutation returns one as data. */
  errorTypeNames?: readonly string[];
  /**
   * Lets the application overrule how a mutation operation runs, whatever its directives say:
   * force a dry run, or keep it from running at all. Called for every mutation operation, inside
   * the execution, so the operation's context is complete. Null leaves the operation as written.
   */
  decide?(
    input: TransactionDecisionInput<Context>,
  ): TransactionDecision | null | Promise<TransactionDecision | null>;
  /** Told how each transactional operation ended, for logs. */
  onSettled?(context: Context, report: TransactionReport, rootFields: readonly string[]): void;
}

export interface TransactionDecisionInput<Context> {
  context: Context;
  schema: GraphQLSchema;
  /** The operation as the caller sent it. */
  document: DocumentNode;
  operationName: string | null | undefined;
  variables: Record<string, unknown> | null | undefined;
  /** Names of the root mutation fields the operation selects. */
  rootFields: readonly string[];
  /** What the operation's own directives ask for. */
  requested: TransactionMode | null;
}

export interface TransactionDecision {
  /** Run in a transaction of this mode, as written (null), or not at all (`skip`). */
  mode: TransactionMode | null | 'skip';
  /** Added in front of the response's errors. With `skip` they are the response. */
  errors?: readonly GraphQLError[];
  /** Merged into the response's `extensions`. */
  extensions?: Record<string, unknown>;
}

/** Response key of the probe that tells an error result from a success one. */
const TYPE_PROBE = '__transactionResultType';

class Rollback extends Error {}

/**
 * `@dryRun` and `@atomic` for mutation operations.
 *
 * GraphQL runs a mutation's root fields one after another, and by default each one commits on its
 * own. This plugin puts the whole operation in one transaction when the operation asks for it:
 *
 * - `mutation @dryRun { … }` runs everything, returns the result as it would be, and rolls back.
 * - `mutation @atomic { … }` commits only if no field failed: neither with a GraphQL error nor by
 *   returning an error object (`CommonError`) as data. Otherwise everything is rolled back.
 *
 * The result of the operation is read inside the transaction, so a dry run shows the state the
 * mutation would leave. `extensions.transaction` says what happened.
 *
 * The application can also overrule the operation's own directives with `decide`: turn a plain
 * mutation into a dry run, or keep it from running. That is how a rule such as "a destructive
 * mutation is previewed before it is applied" is enforced here, in execution, for every caller,
 * instead of in each client.
 *
 * Register it before `useGraphQLModules`. Envelop gives a later plugin's `execute` to an earlier
 * one to call, so only then does this run inside the execution graphql-modules sets up, where the
 * operation's providers exist and the transaction can be opened on the database client the
 * resolvers use. The context handed to `runInTransaction` and `decide` is the one that execution
 * runs with.
 */
export function transactionalMutationsPlugin<Context>(
  options: TransactionalMutationsOptions<Context>,
): Plugin {
  const errorTypeNames = new Set(options.errorTypeNames ?? []);

  const refusalsOf = (schema: GraphQLSchema, names: readonly string[]) =>
    names.map(name => options.refusal(schema, name)).filter((reason): reason is string => !!reason);
  const unsupported = (
    mode: TransactionMode,
    reasons: readonly string[],
    operation: OperationDefinitionNode,
  ) =>
    reasons.map(
      reason =>
        new GraphQLError(`@${mode} cannot be used here: ${reason}`, {
          nodes: operation,
          extensions: { code: 'TRANSACTION_UNSUPPORTED' },
        }),
    );

  return {
    onExecute({ args, executeFn, setExecuteFn, setResultAndStopExecution }) {
      const operation = getOperationAST(args.document, args.operationName);
      if (operation?.operation !== 'mutation') {
        return;
      }
      const requested = modeOf(operation);
      if (!requested && !options.decide) {
        return;
      }

      const rootFields = rootFieldsOf(args.document, operation);
      const rootFieldNames = [...new Set(rootFields.map(field => field.name.value))];
      if (requested) {
        const refusals = refusalsOf(args.schema, rootFieldNames);
        if (refusals.length) {
          setResultAndStopExecution({ errors: unsupported(requested, refusals, operation) });
          return;
        }
      }

      setExecuteFn(async executeArgs => {
        const context = executeArgs.contextValue as Context;
        const decision = (await options.decide?.({
          context,
          schema: args.schema,
          document: args.document,
          operationName: args.operationName,
          variables: args.variableValues as Record<string, unknown> | null | undefined,
          rootFields: rootFieldNames,
          requested,
        })) ?? { mode: requested };
        const decided = <T extends ExecutionResult>(result: T): T => {
          const errors = [...(decision.errors ?? []), ...(result.errors ?? [])];
          return {
            ...result,
            ...(errors.length ? { errors } : {}),
            ...(decision.extensions || result.extensions
              ? { extensions: { ...result.extensions, ...decision.extensions } }
              : {}),
          };
        };

        // A decision that leaves the mode open keeps what the operation asked for. Without this,
        // a `@dryRun` operation whose decision only adds errors or extensions ran for real.
        const mode = decision.mode ?? requested;
        if (mode === 'skip') {
          return decided({});
        }
        if (!mode) {
          const executed: unknown = await executeFn(executeArgs);
          // A stream is passed through as it is: it has no single result to add to.
          return isAsyncIterable(executed) ? executed : decided(executed as ExecutionResult);
        }
        if (mode !== requested) {
          // The decision asked for a transaction the operation did not: same rule as above.
          const refusals = refusalsOf(args.schema, rootFieldNames);
          if (refusals.length) {
            return decided({ errors: unsupported(mode, refusals, operation) });
          }
        }

        const document =
          mode === 'atomic' && errorTypeNames.size
            ? withTypeProbes(args.schema, args.document, operation)
            : args.document;
        let result: ExecutionResult | undefined;
        let failed: string[] = [];
        let committed = false;
        try {
          await options.runInTransaction(context, async () => {
            const executed: unknown = await executeFn({ ...executeArgs, document });
            if (isAsyncIterable(executed)) {
              throw new GraphQLError(`@defer and @stream cannot be combined with @${mode}.`, {
                extensions: { code: 'TRANSACTION_UNSUPPORTED' },
              });
            }
            result = executed as ExecutionResult;
            failed = failuresOf(result, rootFields, errorTypeNames);
            if (mode === 'dryRun' || failed.length) {
              throw new Rollback();
            }
          });
          committed = true;
        } catch (error) {
          if (!(error instanceof Rollback)) {
            throw error;
          }
        }
        const report: TransactionReport = {
          mode,
          committed,
          ...(mode === 'atomic' && failed.length ? { failed } : {}),
        };
        options.onSettled?.(context, report, rootFieldNames);
        return decided({
          ...result,
          extensions: { ...result?.extensions, transaction: report },
        });
      });
    },
  };
}

function modeOf(operation: OperationDefinitionNode): TransactionMode | null {
  const names = new Set(operation.directives?.map(directive => directive.name.value));
  // A dry run never saves anything, so it wins over @atomic when both are present.
  return names.has('dryRun') ? 'dryRun' : names.has('atomic') ? 'atomic' : null;
}

/** The operation's root field nodes, following fragments. `@skip`/`@include` are not evaluated. */
function rootFieldsOf(document: DocumentNode, operation: OperationDefinitionNode): FieldNode[] {
  const fields: FieldNode[] = [];
  const seen = new Set<string>();
  const walk = (selectionSet: SelectionSetNode) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        if (!selection.name.value.startsWith('__')) {
          fields.push(selection);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet);
      } else if (!seen.has(selection.name.value)) {
        seen.add(selection.name.value);
        const fragment = document.definitions.find(
          definition =>
            definition.kind === Kind.FRAGMENT_DEFINITION &&
            definition.name.value === selection.name.value,
        );
        if (fragment?.kind === Kind.FRAGMENT_DEFINITION) {
          walk(fragment.selectionSet);
        }
      }
    }
  };
  walk(operation.selectionSet);
  return fields;
}

/**
 * Adds a `__typename` probe to every root field that returns a union or an interface, so that an
 * error object returned as data can be told from a success without relying on what the caller
 * selected. The probes are removed from the result again.
 *
 * What this cannot see is a field that reports failure in a way of its own, such as a Boolean
 * that comes back false: to `@atomic` that is a field that succeeded. A mutation should fail by
 * throwing or by returning an error type.
 */
function withTypeProbes(
  schema: GraphQLSchema,
  document: DocumentNode,
  operation: OperationDefinitionNode,
): DocumentNode {
  const mutationType = schema.getMutationType();
  if (!mutationType) {
    return document;
  }
  const probe: FieldNode = {
    kind: Kind.FIELD,
    alias: { kind: Kind.NAME, value: TYPE_PROBE },
    name: { kind: Kind.NAME, value: '__typename' },
  };
  const rewrite = (selectionSet: SelectionSetNode): SelectionSetNode => ({
    ...selectionSet,
    selections: selectionSet.selections.map(selection => {
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        return { ...selection, selectionSet: rewrite(selection.selectionSet) };
      }
      if (selection.kind !== Kind.FIELD || !selection.selectionSet) {
        return selection;
      }
      const field = mutationType.getFields()[selection.name.value];
      if (!field || !isAbstractType(getNamedType(field.type))) {
        return selection;
      }
      return {
        ...selection,
        selectionSet: {
          ...selection.selectionSet,
          // First, not last: when two selections share a response key, execution resolves the
          // one that comes first. A caller's own field under the probe's key can then not stand
          // in for the type name and hide an error result.
          selections: [probe, ...selection.selectionSet.selections],
        },
      };
    }),
  });
  return {
    ...document,
    definitions: document.definitions.map(definition => {
      if (definition === operation) {
        return { ...definition, selectionSet: rewrite(definition.selectionSet) };
      }
      // A fragment on the mutation type can only be spread at the root.
      if (
        definition.kind === Kind.FRAGMENT_DEFINITION &&
        definition.typeCondition.name.value === mutationType.name
      ) {
        return { ...definition, selectionSet: rewrite(definition.selectionSet) };
      }
      return definition;
    }),
  };
}

/** What failed in a result: GraphQL errors, and root fields that returned an error type. */
function failuresOf(
  result: ExecutionResult,
  rootFields: readonly FieldNode[],
  errorTypeNames: ReadonlySet<string>,
): string[] {
  const failed: string[] = [];
  for (const error of result.errors ?? []) {
    const where = error.path?.length ? `${error.path.join('.')}: ` : '';
    failed.push(`${where}${error.message}`);
  }
  const data = result.data as Record<string, unknown> | null | undefined;
  if (data) {
    for (const field of rootFields) {
      const key = field.alias?.value ?? field.name.value;
      const errorType = takeErrorType(data[key], errorTypeNames);
      if (errorType) {
        failed.push(`${key}: returned ${errorType}`);
      }
    }
  }
  return failed;
}

/** Removes the probes from a root field's value and returns the first error type among them. */
function takeErrorType(value: unknown, errorTypeNames: ReadonlySet<string>): string | null {
  if (Array.isArray(value)) {
    let found: string | null = null;
    for (const item of value) {
      found = takeErrorType(item, errorTypeNames) ?? found;
    }
    return found;
  }
  if (value && typeof value === 'object' && TYPE_PROBE in value) {
    const record = value as Record<string, unknown>;
    const typeName = record[TYPE_PROBE];
    delete record[TYPE_PROBE];
    return typeof typeName === 'string' && errorTypeNames.has(typeName) ? typeName : null;
  }
  return null;
}
