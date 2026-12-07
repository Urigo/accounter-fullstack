import { GraphQLError, type GraphQLSchema } from 'graphql';
import type { Plugin } from 'graphql-yoga';
import { agentDirectiveOfMutation } from '../agent/agent-directive.js';
import { createAgentSupport } from '../agent/agent-support.js';
import { createConfirmations } from '../agent/confirmation.js';
import { operationInjectorOf } from '../agent/operation-injector.js';
import { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import type { AccounterContext } from '../shared/types/index.js';
import { agentClientOf, agentSurfacePlugin } from './agent-surface-plugin.js';
import { schemaSearchPlugin } from './schema-search-plugin.js';
import { transactionalMutationsPlugin } from './transactional-mutations-plugin.js';

/** Where schema search is served, next to the GraphQL endpoint. */
export const SCHEMA_SEARCH_PATH = '/graphql/schema';

/** The request header an agent sends a confirmation token back in. */
export const AGENT_CONFIRM_HEADER = 'x-agent-confirm';

export interface AgentPluginsOptions {
  /**
   * Key material for confirmation tokens. Every server instance must have the same one, or a
   * token issued by one instance is refused by the next.
   */
  confirmationSecret: string | Uint8Array;
}

type Context = GraphQLModules.Context & AccounterContext & { request?: Request };

/**
 * The plugins that make the GraphQL API usable by agents, wired to this application:
 * schema search over HTTP, the `@agent` rule for requests that declare an agent client,
 * `@dryRun` / `@atomic` mutation operations on the request's database client, and the
 * preview-then-confirm rule for destructive mutations.
 *
 * Register them before `useGraphQLModules`: the transaction plugin has to run inside the
 * execution graphql-modules sets up, where the operation's providers exist. It reaches them
 * through `operationInjectorOf`, because a plugin is not handed `context.injector`.
 */
export function agentPlugins(schema: GraphQLSchema, options: AgentPluginsOptions): Plugin[] {
  const support = createAgentSupport(schema);
  const confirmations = createConfirmations({ secret: options.confirmationSecret });
  const refusal = (executedSchema: GraphQLSchema, fieldName: string) => {
    const agent = agentDirectiveOfMutation(executedSchema, fieldName);
    if (!agent) {
      return `Mutation.${fieldName} is not marked @agent, so its side effects have not been reviewed.`;
    }
    return agent.external
      ? `Mutation.${fieldName} has effects outside the database (@agent(external: true)) that a rollback cannot undo.`
      : null;
  };
  return [
    schemaSearchPlugin({
      path: SCHEMA_SEARCH_PATH,
      sdl: () => support.sdl,
      search: request => support.search(request),
      operations: () => support.catalog(),
    }),
    agentSurfacePlugin({ hintFor: coordinate => support.hintFor(coordinate) }),
    transactionalMutationsPlugin<Context>({
      runInTransaction: (context, fn) =>
        operationInjectorOf(context)
          .get(TenantAwareDBClient)
          .transaction(() => fn()),
      refusal,
      /**
       * A destructive mutation sent by an agent is not applied until the agent sends it again
       * with the token of its preview. See `agent/confirmation.ts`.
       */
      decide: async ({ context, schema: executedSchema, rootFields, requested, ...operation }) => {
        if (!agentClientOf(context.request)) {
          return null;
        }
        const destructive = rootFields.filter(
          name => agentDirectiveOfMutation(executedSchema, name)?.destructive,
        );
        if (!destructive.length) {
          return null;
        }
        const auth = await operationInjectorOf(context).get(AuthContextProvider).getAuthContext();
        const principal = [
          auth?.user?.userId ?? auth?.authType ?? '',
          auth?.tenant?.businessId ?? '',
        ].join('|');
        const presented = context.request?.headers.get(AGENT_CONFIRM_HEADER);
        if (presented && confirmations.verify(presented, principal, operation)) {
          if (context.requestLog) {
            context.requestLog.confirmed = true;
          }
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
        const previewable = rootFields.every(name => !refusal(executedSchema, name));
        return {
          mode: previewable ? 'dryRun' : 'skip',
          errors: [
            new GraphQLError(
              previewable
                ? `Not applied: ${what} is destructive and needs confirmation. The data in this response is a preview; nothing was saved. To apply it, send the same operation and variables again with the confirmation token.${stale}`
                : `Not applied: ${what} is destructive and needs confirmation. It cannot be previewed, because it has effects outside the database. To apply it, send the same operation and variables again with the confirmation token.${stale}`,
              { extensions: { code: 'AGENT_CONFIRMATION_REQUIRED' } },
            ),
          ],
          extensions,
        };
      },
      errorTypeNames: ['CommonError'],
      onSettled: (context, report, rootFields) => {
        if (context.requestLog) {
          context.requestLog.transaction = { mode: report.mode, committed: report.committed };
          context.requestLog.mutationFields = [...rootFields];
        }
      },
    }),
  ];
}
