import { Kind, type GraphQLField, type GraphQLSchema } from 'graphql';

/** What `@agent` says about a mutation. */
export interface AgentDirective {
  destructive: boolean;
  external: boolean;
}

/** The request header an agent client (an MCP server, an agent SDK) names itself with. */
export const AGENT_CLIENT_HEADER = 'x-agent-client';

/** The request header an agent sends a confirmation token back in. */
export const AGENT_CONFIRM_HEADER = 'x-agent-confirm';

/**
 * The three directives of the agent API, as SDL to add to a schema's type definitions.
 *
 * - `@agent` on a mutation field opens it to agents and says how careful to be with it.
 * - `@dryRun` and `@atomic` on a mutation operation are what a caller asks for.
 *
 * The descriptions are part of the contract: an agent reads them when it searches the schema.
 */
export const agentApiDirectives = /* GraphQL */ `
  """
  Marks a mutation as available to AI agents (requests that declare themselves with the
  X-Agent-Client header). A mutation without it is refused for those requests; other callers are
  not affected. Queries need no marker: an agent reads what its user may read, apart from the
  queries and fields the server closes to agents.
  """
  directive @agent(
    """
    Removes records, or data the API cannot put back: a delete, a merge, an irreversible lock,
    close or issue. For an agent request the server does not apply it the first time: it returns a
    preview (see @dryRun) and a confirmation token, and applies the same operation when it is sent
    again with the token in the X-Agent-Confirm header.
    """
    destructive: Boolean! = false
    """
    Has effects outside the request's database transaction: a call to another system, or a write
    on a separate connection. It cannot be previewed with @dryRun or made part of an @atomic
    operation.
    """
    external: Boolean! = false
  ) on FIELD_DEFINITION

  """
  Runs the mutation and returns its result, then rolls every database change back. Nothing is
  saved. The result shows what the mutation would return, read inside the same transaction.
  """
  directive @dryRun on MUTATION

  """
  Makes the whole mutation operation all-or-nothing: if any root field fails, or returns an error
  result, every database change of the operation is rolled back.
  """
  directive @atomic on MUTATION
`;

/**
 * The agent client a request names itself as, or null when it is not an agent's.
 *
 * Sending the header is what makes a request an agent's, not what the header says: a blank value,
 * or one with nothing printable in it, still names an agent (`unknown`). Otherwise a client that
 * filled it in badly would be let past every rule for agents.
 */
export function agentClientOf(request: Request | undefined): string | null {
  const value = request?.headers.get(AGENT_CLIENT_HEADER);
  if (value === null || value === undefined) {
    return null;
  }
  // Printable ASCII only, bounded: the value ends up in log lines.
  return (
    value
      .replace(/[^\x20-\x7e]/g, '')
      .trim()
      .slice(0, 120) || 'unknown'
  );
}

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
