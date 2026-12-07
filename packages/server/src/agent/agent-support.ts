import { isScalarType, isSpecifiedScalarType, type GraphQLSchema } from 'graphql';
import { printSchemaWithDirectives } from '@graphql-tools/utils';
import { log } from '../observability/log.js';
import { agentDirectiveOfMutation, QUERIES_CLOSED_TO_AGENTS } from './agent-directive.js';
import { notes } from './catalog/notes.js';
import { operations } from './catalog/operations.js';
import { synonyms } from './catalog/synonyms.js';
import {
  SchemaSearch,
  type SchemaSearchRequest,
  type SchemaSearchResult,
} from './schema-search/schema-search.js';

/** Characters of SDL an error hint may take: enough for one type, not a second answer. */
const HINT_BUDGET = 2500;

/**
 * Everything the server offers an agent beyond plain GraphQL, built once from the schema:
 * the schema as SDL (with applied directives, which introspection cannot carry), search over it,
 * and the catalog of ready-made operations and domain notes.
 *
 * Search shows what an agent can use: the mutations marked `@agent`, and every query but the few
 * closed to agents.
 */
export interface AgentSupport {
  sdl: string;
  search(request: SchemaSearchRequest): SchemaSearchResult;
  /** The definition of one coordinate, for an error hint. */
  hintFor(coordinate: string): string | null;
  /** The operations catalog and the note titles, as served at `/graphql/schema/operations`. */
  catalog(): unknown;
}

export function createAgentSupport(schema: GraphQLSchema): AgentSupport {
  const mutationTypeName = schema.getMutationType()?.name;
  const queryTypeName = schema.getQueryType()?.name;
  let search: SchemaSearch | null = null;
  const getSearch = () =>
    (search ??= new SchemaSearch(schema, {
      isVisible: ({ typeName, fieldName }) =>
        typeName === mutationTypeName
          ? !!agentDirectiveOfMutation(schema, fieldName)
          : typeName !== queryTypeName || !QUERIES_CLOSED_TO_AGENTS.has(fieldName),
      synonyms,
      operations,
      notes,
      printedDirectives: ['agent'],
      onInvalidOperation: (name, errors) =>
        log('error', 'agent-catalog-operation-invalid', { name, errors }),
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
