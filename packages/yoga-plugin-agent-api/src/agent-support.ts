import { isScalarType, isSpecifiedScalarType, type GraphQLSchema } from 'graphql';
import { printSchemaWithDirectives } from '@graphql-tools/utils';
import { agentAccess, type AgentAccessOptions } from './agent-access.js';
import {
  SchemaSearch,
  type Note,
  type OperationSource,
  type SchemaSearchRequest,
  type SchemaSearchResult,
} from './schema-search/schema-search.js';

/** Characters of SDL an error hint may take: enough for one type, not a second answer. */
const HINT_BUDGET = 2500;

/**
 * What an application adds to its schema for agents: the things a schema cannot say.
 *
 * - `operations`: named, reviewed documents for the common tasks. An agent runs one by name or
 *   adapts it. Each is validated against the schema; one that no longer validates is left out
 *   and reported (`onInvalidOperation`).
 * - `notes`: short pieces of domain knowledge that no single type or field owns.
 * - `synonyms`: words callers use for something the schema names differently.
 */
export interface AgentCatalog {
  operations?: readonly OperationSource[];
  notes?: readonly Note[];
  synonyms?: Record<string, readonly string[]>;
}

export interface AgentSupportOptions extends AgentAccessOptions {
  catalog?: AgentCatalog;
  /** Called for a catalog operation that does not validate against the schema. */
  onInvalidOperation?(name: string, errors: readonly string[]): void;
}

/**
 * Everything a server offers an agent beyond plain GraphQL, built once from the schema:
 * the schema as SDL (with applied directives, which introspection cannot carry), search over it,
 * and the catalog of ready-made operations and domain notes.
 *
 * Search shows what an agent can use: the mutations marked `@agent`, and every query and field but
 * the few closed to agents.
 */
export interface AgentSupport {
  sdl: string;
  search(request: SchemaSearchRequest): SchemaSearchResult;
  /** The definition of one coordinate, for an error hint. */
  hintFor(coordinate: string): string | null;
  /** The operations catalog and the note titles, as served at `<search path>/operations`. */
  catalog(): unknown;
}

export function createAgentSupport(
  schema: GraphQLSchema,
  options: AgentSupportOptions = {},
): AgentSupport {
  // Read now and not with the first search, so that a server does not start with a closed field
  // that its schema does not have.
  const isVisible = agentAccess(schema, options);
  let search: SchemaSearch | null = null;
  const getSearch = () =>
    (search ??= new SchemaSearch(schema, {
      isVisible,
      synonyms: options.catalog?.synonyms,
      operations: options.catalog?.operations,
      notes: options.catalog?.notes,
      printedDirectives: ['agent'],
      onInvalidOperation: options.onInvalidOperation,
    }));

  let sdl: string | null = null;
  return {
    get sdl() {
      return (sdl ??= printSchemaWithDirectives(schema));
    },
    search: request => getSearch().search(request),
    hintFor: coordinate => {
      const type = schema.getType(coordinate);
      if (type && isScalarType(type)) {
        // A scalar is its format. Where it is used, which a slice would add, says nothing about
        // a value that was refused.
        const format = isSpecifiedScalarType(type)
          ? null
          : type.description?.replace(/\s+/g, ' ').trim();
        return format ? `"""${format.replace(/"""/g, '\\"""')}"""\nscalar ${type.name}` : null;
      }
      return getSearch().search({ coordinates: [coordinate], budget: HINT_BUDGET }).sdl;
    },
    catalog: () => ({
      operations: getSearch().operations,
      notes: getSearch().notes.map(({ id, title }) => ({ id, title })),
    }),
  };
}
