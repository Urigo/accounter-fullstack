import type { GraphQLSchema } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import {
  AGENT_CONFIRM_HEADER,
  agentApiPlugins,
  createAgentSupport,
  DEFAULT_SCHEMA_SEARCH_PATH,
  type AgentApiOptions,
  type AgentSupport,
} from '@accounter/yoga-plugin-agent-api';
import { notes } from '../agent/catalog/notes.js';
import { operations } from '../agent/catalog/operations.js';
import { synonyms } from '../agent/catalog/synonyms.js';
import { FIELDS_CLOSED_TO_AGENTS } from '../agent/closed-fields.js';
import { QUERIES_CLOSED_TO_AGENTS } from '../agent/closed-queries.js';
import { operationInjectorOf } from '../agent/operation-injector.js';
import { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import { getLogger } from '../observability/log.js';
import type { AccounterContext } from '../shared/types/index.js';

const { log } = getLogger(import.meta.url);

/** Where schema search is served, next to the GraphQL endpoint. */
export const SCHEMA_SEARCH_PATH = DEFAULT_SCHEMA_SEARCH_PATH;

export { AGENT_CONFIRM_HEADER };

export interface AgentPluginsOptions {
  /**
   * Key material for confirmation tokens. Every server instance must have the same one, or a
   * token issued by one instance is refused by the next.
   */
  confirmationSecret: string | Uint8Array;
}

type Context = GraphQLModules.Context & AccounterContext & { request?: Request };

/** What this application adds to the generic agent API: its catalog and what it closes to agents. */
const agentSupportOptions = {
  catalog: { operations, notes, synonyms },
  closedQueries: QUERIES_CLOSED_TO_AGENTS,
  closedFields: FIELDS_CLOSED_TO_AGENTS,
  onInvalidOperation: (name: string, errors: readonly string[]) =>
    log('error', 'agent-catalog-operation-invalid', { name, errors }),
} satisfies Pick<
  AgentApiOptions<Context>,
  'catalog' | 'closedQueries' | 'closedFields' | 'onInvalidOperation'
>;

/** Schema search, error hints and the catalog over this application's schema. */
export function createAccounterAgentSupport(schema: GraphQLSchema): AgentSupport {
  return createAgentSupport(schema, agentSupportOptions);
}

/**
 * The plugins that make the GraphQL API usable by agents, wired to this application. The rules
 * themselves are `@accounter/yoga-plugin-agent-api`, which knows nothing about Accounter:
 * schema search over HTTP, the `@agent` rule for requests that declare an agent client,
 * `@dryRun` / `@atomic` mutation operations, and the preview-then-confirm rule for destructive
 * mutations. What is supplied here is what only this application knows: its catalog, the
 * queries and fields closed to agents, the request's database client to open the transaction on,
 * and who the caller is.
 *
 * Register them before `useGraphQLModules`: the transaction plugin has to run inside the
 * execution graphql-modules sets up, where the operation's providers exist. It reaches them
 * through `operationInjectorOf`, because a plugin is not handed `context.injector`.
 */
export function agentPlugins(schema: GraphQLSchema, options: AgentPluginsOptions): Plugin[] {
  return agentApiPlugins<Context>(
    {
      schema,
      searchPath: SCHEMA_SEARCH_PATH,
      ...agentSupportOptions,
      refusalAdvice:
        'If the task needs it, say so with submitAgentFeedback and ask the user to do this step in Accounter.',
      transactions: {
        run: (context, fn) =>
          operationInjectorOf(context)
            .get(TenantAwareDBClient)
            .transaction(() => fn()),
        errorTypeNames: ['CommonError'],
        onSettled: (context, report, rootFields) => {
          if (context.requestLog) {
            context.requestLog.transaction = { mode: report.mode, committed: report.committed };
            context.requestLog.mutationFields = [...rootFields];
          }
        },
      },
      confirmation: {
        secret: options.confirmationSecret,
        // The label tokens were derived with before the plugins moved to their own package.
        namespace: 'accounter/agent-confirmation/v1',
        // The acting user and the business written to.
        principalOf: async context => {
          const auth = await operationInjectorOf(context).get(AuthContextProvider).getAuthContext();
          return [auth?.user?.userId ?? auth?.authType ?? '', auth?.tenant?.businessId ?? ''].join(
            '|',
          );
        },
        onConfirmed: context => {
          if (context.requestLog) {
            context.requestLog.confirmed = true;
          }
        },
      },
    },
    createAccounterAgentSupport(schema),
  );
}
