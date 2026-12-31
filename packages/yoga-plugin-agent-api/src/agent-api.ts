import { GraphQLError, type GraphQLSchema } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import type { AgentAccessOptions } from './agent-access.js';
import {
  AGENT_CONFIRM_HEADER,
  agentClientOf,
  agentDirectiveOfMutation,
} from './agent-directive.js';
import { useAgentRules } from './agent-rules.js';
import { createAgentSupport, type AgentCatalog, type AgentSupport } from './agent-support.js';
import { createConfirmations } from './confirmation.js';
import { useSchemaSearch } from './schema-search-endpoint.js';
import { useTransactionalMutations, type TransactionReport } from './transactional-mutations.js';

/** Where schema search is served unless `searchPath` says otherwise: next to `/graphql`. */
export const DEFAULT_SCHEMA_SEARCH_PATH = '/graphql/schema';

/** `extensions.code` of the error a destructive mutation gets until it is confirmed. */
export const AGENT_CONFIRMATION_REQUIRED = 'AGENT_CONFIRMATION_REQUIRED';

export interface AgentApiTransactions<Context> {
  /**
   * Runs `fn` inside one database transaction that covers everything the operation's resolvers
   * do. It must commit when `fn` resolves and roll back when it throws, rethrowing the error.
   *
   * The resolvers have to write through the connection this opens, or a dry run is not one. In
   * most servers that means the request's database client is on the context, and this calls its
   * `transaction()`.
   */
  run(context: Context, fn: () => Promise<void>): Promise<void>;
  /** Object types that mean "this field failed" when a mutation returns one as data. */
  errorTypeNames?: readonly string[];
  /** Told how each `@dryRun` / `@atomic` operation ended, for logs. */
  onSettled?(context: Context, report: TransactionReport, rootFields: readonly string[]): void;
}

export interface AgentApiConfirmation<Context> {
  /**
   * Key material for confirmation tokens. Every server instance must have the same one, or a
   * token issued by one instance is refused by the next.
   */
  secret: string | Uint8Array;
  /** See `ConfirmationsOptions.namespace`. */
  namespace?: string;
  /** How long a token confirms for. Ten minutes by default. */
  ttlMs?: number;
  /**
   * Who is asking, as one string: the acting user and, in a multi-tenant application, the tenant
   * written to. A token confirms only for the principal it was issued to.
   */
  principalOf(context: Context): string | Promise<string>;
  /** Told that an operation ran because its token checked out, for logs. */
  onConfirmed?(context: Context): void;
}

export interface AgentApiOptions<Context> extends AgentAccessOptions {
  /** The schema the server executes. Search and the SDL endpoint are built from it. */
  schema: GraphQLSchema;
  /** Path of the schema search endpoint. `/graphql/schema` by default. */
  searchPath?: string;
  /** Ready-made operations, domain notes and synonyms that search returns with the schema. */
  catalog?: AgentCatalog;
  /** See `AgentRulesOptions.refusalAdvice`. */
  refusalAdvice?: string;
  /**
   * How to put a mutation operation in one transaction. Without it `@dryRun` and `@atomic` are
   * refused, and a destructive mutation is confirmed without a preview.
   */
  transactions?: AgentApiTransactions<Context>;
  /**
   * Preview-then-confirm for mutations marked `@agent(destructive: true)`. Without it they run
   * for an agent like any other marked mutation.
   */
  confirmation?: AgentApiConfirmation<Context>;
  /** Called for a catalog operation that does not validate against the schema. */
  onInvalidOperation?(name: string, errors: readonly string[]): void;
}

const NO_TRANSACTIONS =
  'this server cannot run a mutation in a transaction that can be rolled back.';

/**
 * Makes a GraphQL API usable by AI agents as it is, with the rules enforced where the operation
 * runs:
 *
 * - **Schema search** over HTTP (`useSchemaSearch`): an agent describes what it needs and gets
 *   the part of the schema that covers it, with the catalog's operations and notes.
 * - **The `@agent` rule** (`useAgentRules`) for requests that declare an agent client with the
 *   `X-Agent-Client` header: a mutation runs only if it is marked, the queries and fields the
 *   application closes are refused, and an input error comes with the definition of the type it
 *   is about.
 * - **`@dryRun` and `@atomic`** (`useTransactionalMutations`) for mutation operations.
 * - **Preview, then confirm**: a mutation marked `@agent(destructive: true)` sent by an agent is
 *   not applied the first time. The agent gets a dry run and a token, and the same operation is
 *   applied when it comes back with the token (`createConfirmations`).
 *
 * The schema declares the directives (`agentApiDirectives`) and marks its mutations.
 *
 * This is one plugin that adds the four above right after itself. Put it before the plugin that
 * sets up per-operation state (`useGraphQLModules`, a plugin that opens the request's database
 * client): Envelop gives a later plugin's `execute` to an earlier one to call, so only then do
 * `transactions.run` and `confirmation.principalOf` see the context the resolvers run with.
 */
export function useAgentApi<Context = unknown>(options: AgentApiOptions<Context>): Plugin {
  return {
    onPluginInit({ addPlugin }) {
      for (const plugin of agentApiPlugins(options)) {
        addPlugin(plugin as Parameters<typeof addPlugin>[0]);
      }
    },
  };
}

/** The plugins `useAgentApi` adds, for a server that wants to place or replace one itself. */
export function agentApiPlugins<Context = unknown>(
  options: AgentApiOptions<Context>,
  support: AgentSupport = createAgentSupport(options.schema, options),
): Plugin[] {
  const { transactions, confirmation } = options;
  const confirmations = confirmation
    ? createConfirmations({
        secret: confirmation.secret,
        namespace: confirmation.namespace,
        ttlMs: confirmation.ttlMs,
      })
    : null;

  /** Why a mutation cannot run in a transaction that may be rolled back; null when it can. */
  const refusal = (schema: GraphQLSchema, fieldName: string) => {
    if (!transactions) {
      return `Mutation.${fieldName}: ${NO_TRANSACTIONS}`;
    }
    const agent = agentDirectiveOfMutation(schema, fieldName);
    if (!agent) {
      return `Mutation.${fieldName} is not marked @agent, so its side effects have not been reviewed.`;
    }
    return agent.external
      ? `Mutation.${fieldName} has effects outside the database (@agent(external: true)) that a rollback cannot undo.`
      : null;
  };

  return [
    useSchemaSearch({
      path: options.searchPath ?? DEFAULT_SCHEMA_SEARCH_PATH,
      sdl: () => support.sdl,
      search: request => support.search(request),
      operations: () => support.catalog(),
    }),
    useAgentRules({
      hintFor: coordinate => support.hintFor(coordinate),
      closedQueries: options.closedQueries,
      closedFields: options.closedFields,
      refusalAdvice: options.refusalAdvice,
    }),
    useTransactionalMutations<Context>({
      runInTransaction: (context, fn) => {
        if (!transactions) {
          // Not reached: `refusal` turns every transactional operation away first.
          throw new Error(NO_TRANSACTIONS);
        }
        return transactions.run(context, fn);
      },
      refusal,
      errorTypeNames: transactions?.errorTypeNames,
      onSettled: transactions?.onSettled,
      /**
       * A destructive mutation sent by an agent is not applied until the agent sends it again
       * with the token of its preview. See `confirmation.ts`.
       */
      decide:
        confirmation && confirmations
          ? async ({ context, schema, rootFields, requested, ...operation }) => {
              const request = (context as { request?: Request } | null)?.request;
              if (!agentClientOf(request)) {
                return null;
              }
              const destructive = rootFields.filter(
                name => agentDirectiveOfMutation(schema, name)?.destructive,
              );
              if (!destructive.length) {
                return null;
              }
              const principal = await confirmation.principalOf(context);
              const presented = request?.headers.get(AGENT_CONFIRM_HEADER);
              if (presented && confirmations.verify(presented, principal, operation)) {
                confirmation.onConfirmed?.(context);
                return null;
              }

              const extensions = {
                confirmation: {
                  ...confirmations.issue(principal, operation),
                  header: AGENT_CONFIRM_HEADER,
                  fields: destructive.map(name => `Mutation.${name}`),
                },
              };
              if (requested === 'dryRun') {
                return { mode: 'dryRun', extensions };
              }
              const what = destructive.map(name => `Mutation.${name}`).join(', ');
              const stale = presented
                ? ' The token that was sent does not match: a token confirms one exact operation and set of variables, by the caller it was issued to, for a few minutes.'
                : '';
              const previewable = rootFields.every(name => !refusal(schema, name));
              return {
                mode: previewable ? 'dryRun' : 'skip',
                errors: [
                  new GraphQLError(
                    previewable
                      ? `Not applied: ${what} is destructive and needs confirmation. The data in this response is a preview; nothing was saved. To apply it, send the same operation and variables again with the confirmation token.${stale}`
                      : `Not applied: ${what} is destructive and needs confirmation. It cannot be previewed${transactions ? ', because it has effects outside the database' : ''}. To apply it, send the same operation and variables again with the confirmation token.${stale}`,
                    { extensions: { code: AGENT_CONFIRMATION_REQUIRED } },
                  ),
                ],
                extensions,
              };
            }
          : undefined,
    }),
  ];
}
