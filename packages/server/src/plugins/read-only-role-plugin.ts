import { getOperationAST, Kind, type DocumentNode, type OperationDefinitionNode } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import { operationInjectorOf } from '../agent/operation-injector.js';
import { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import { isReadOnlyAuth, readOnlyMutationError } from '../shared/helpers/read-only-role.js';

export interface ReadOnlyRolesOptions {
  /**
   * Whether the operation's caller is a read-only member. By default, read from the request's
   * auth context. Given the context the operation executes with.
   */
  isReadOnly?(context: unknown): boolean | Promise<boolean>;
}

const callerIsReadOnly = async (context: unknown): Promise<boolean> =>
  isReadOnlyAuth(await operationInjectorOf(context).get(AuthContextProvider).getAuthContext());

/**
 * Refuses every mutation operation of a read-only member (`demo_viewer`), in one place.
 *
 * The rule is on the operation, not on fields: whatever the mutation is, and whether or not
 * anyone remembered to put a directive on it, it does not run. The refusal comes before
 * execution starts, so no resolver is called, no variable is read and no transaction is opened.
 * Each root field of the operation gets an error with the code `READ_ONLY_ROLE`.
 *
 * It decides by the caller's role, not by how the request arrived, so it covers an agent that
 * connects with a read-only member's credentials too.
 *
 * Register it before `useGraphQLModules`, after the agent plugins. The caller's role is known
 * only inside the execution graphql-modules sets up (`operationInjectorOf`), which is why the
 * check wraps `execute` and does not answer from `onExecute` itself. After the agent plugins, so
 * that it wraps theirs: a `@dryRun` mutation is refused before their transaction opens.
 *
 * This is the first of two layers. The second is the database: a read-only member's transactions
 * are `READ ONLY` (`TenantAwareDBClient`), which stops the writes a query makes.
 */
export function useReadOnlyRoles(options: ReadOnlyRolesOptions = {}): Plugin {
  const isReadOnly = options.isReadOnly ?? callerIsReadOnly;

  return {
    onExecute({ args, executeFn, setExecuteFn }) {
      const operation = getOperationAST(args.document, args.operationName);
      if (operation?.operation !== 'mutation') {
        return;
      }
      setExecuteFn(async executeArgs => {
        if (!(await isReadOnly(executeArgs.contextValue))) {
          return executeFn(executeArgs);
        }
        return {
          errors: rootFieldNamesOf(args.document, operation).map(readOnlyMutationError),
        };
      });
    },
  };
}

/** The names of the operation's root fields, following fragments, each once. */
function rootFieldNamesOf(document: DocumentNode, operation: OperationDefinitionNode): string[] {
  const fragments = new Map(
    document.definitions.flatMap(definition =>
      definition.kind === Kind.FRAGMENT_DEFINITION
        ? [[definition.name.value, definition] as const]
        : [],
    ),
  );
  const names = new Set<string>();
  const seenFragments = new Set<string>();
  const walk = (selections: typeof operation.selectionSet.selections): void => {
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        names.add(selection.name.value);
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
  return [...names];
}
