import { Kind, type GraphQLField, type GraphQLSchema } from 'graphql';

/** What `@agent` says about a mutation. See `modules/agent/typeDefs/agent.graphql.ts`. */
export interface AgentDirective {
  destructive: boolean;
  external: boolean;
}

/** The request header an agent client (the MCP server) names itself with. */
export const AGENT_CLIENT_HEADER = 'x-agent-client';

/**
 * Queries a request that declares an agent client may not run. Every other query is open to
 * agents: what a caller may read is decided by authentication and row-level security, the same
 * for an agent as for the user it acts for. The exception is text that other agents wrote, which
 * would reach this one as if it were instructions.
 */
export const QUERIES_CLOSED_TO_AGENTS: ReadonlySet<string> = new Set(['agentFeedback']);

/**
 * Reads `@agent` off a field definition, or null when the field does not carry it.
 *
 * Applied directives are not part of a built schema's type objects (nor of introspection), so this
 * reads the definition's AST node, which graphql-modules and graphql-tools keep.
 */
export function agentDirectiveOf(field: GraphQLField<unknown, unknown>): AgentDirective | null {
  const directive = field.astNode?.directives?.find(node => node.name.value === 'agent');
  if (!directive) {
    return null;
  }
  const flag = (name: string) => {
    const value = directive.arguments?.find(argument => argument.name.value === name)?.value;
    return value?.kind === Kind.BOOLEAN && value.value;
  };
  return { destructive: flag('destructive'), external: flag('external') };
}

/** `@agent` of a root mutation field by name; null when it is absent or the field is unknown. */
export function agentDirectiveOfMutation(
  schema: GraphQLSchema,
  fieldName: string,
): AgentDirective | null {
  const field = schema.getMutationType()?.getFields()[fieldName];
  return field ? agentDirectiveOf(field) : null;
}
