import { isInterfaceType, isObjectType, type GraphQLSchema } from 'graphql';
import { agentDirectiveOfMutation } from './agent-directive.js';
import type { FieldVisibility } from './schema-search/graph.js';

/** What an application closes to agents, besides the mutations it does not mark `@agent`. */
export interface AgentAccessOptions {
  /**
   * Root query fields an agent may not run. None by default: what a caller may read is decided
   * by authentication, the same for an agent as for the user it acts for. List a query that
   * returns text other agents or outsiders wrote, which would reach this agent as if it were
   * instructions.
   */
  closedQueries?: ReadonlySet<string>;
  /**
   * Fields an agent may not select, as schema coordinates (`Customer.notes`), whichever query or
   * mutation leads to them. For text of that kind on a type that open fields return as well:
   * closing the queries it was written for leaves every other way to it open.
   *
   * A field of an interface is closed on every type that implements it, and a field of an
   * implementing type on its interfaces, through which it would be read just the same. A
   * coordinate the schema does not have is an error.
   */
  closedFields?: ReadonlySet<string>;
}

/**
 * Which fields an agent may select: the one answer both the rule that refuses an operation and
 * the schema search that offers fields go by.
 *
 * - A field in `closedFields` is closed, wherever it is.
 * - A mutation is open only when it is marked `@agent`.
 * - A query is open unless it is in `closedQueries`.
 * - Every other field is open.
 */
export function agentAccess(
  schema: GraphQLSchema,
  options: AgentAccessOptions = {},
): FieldVisibility {
  const mutationTypeName = schema.getMutationType()?.name;
  const queryTypeName = schema.getQueryType()?.name;
  const closed = closedCoordinates(schema, options.closedFields ?? new Set());
  return ({ typeName, fieldName }) => {
    if (closed.has(`${typeName}.${fieldName}`)) {
      return false;
    }
    if (typeName === mutationTypeName) {
      return !!agentDirectiveOfMutation(schema, fieldName);
    }
    return typeName !== queryTypeName || !options.closedQueries?.has(fieldName);
  };
}

/** The coordinates given, with the ones through which the same fields can be read. */
function closedCoordinates(schema: GraphQLSchema, given: ReadonlySet<string>): Set<string> {
  const closed = new Set<string>();
  for (const coordinate of given) {
    const [typeName = '', fieldName = '', ...rest] = coordinate.split('.');
    const type = schema.getType(typeName);
    if (
      rest.length ||
      !(isObjectType(type) || isInterfaceType(type)) ||
      !type.getFields()[fieldName]
    ) {
      // Skipping it would leave open what it was meant to close, such as a field since renamed.
      throw new Error(
        `closedFields has "${coordinate}", which is not a field of an object type or interface of the schema.`,
      );
    }
    const { objects, interfaces } = isInterfaceType(type)
      ? schema.getImplementations(type)
      : { objects: [], interfaces: [] };
    for (const declaring of [type, ...interfaces, ...objects]) {
      closed.add(`${declaring.name}.${fieldName}`);
      for (const implemented of declaring.getInterfaces()) {
        if (implemented.getFields()[fieldName]) {
          closed.add(`${implemented.name}.${fieldName}`);
        }
      }
    }
  }
  return closed;
}
