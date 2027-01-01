import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, type GraphQLSchema } from 'graphql';
import { agentAccess, SchemaSearch } from '@accounter/yoga-plugin-agent-api';
import { FIELDS_CLOSED_TO_AGENTS } from '../../closed-fields.js';
import { QUERIES_CLOSED_TO_AGENTS } from '../../closed-queries.js';
import { notes } from '../notes.js';
import { operations } from '../operations.js';
import { synonyms } from '../synonyms.js';

/** The schema codegen writes at the repo root. Generated and git-ignored. */
const SCHEMA_PATH = fileURLToPath(new URL('../../../../../../schema.graphql', import.meta.url));

/**
 * The catalog can only be checked against the real schema, and a fresh checkout has none until
 * codegen runs. The suites that need it are skipped then, under a name that says what to run.
 */
export const hasSchema = existsSync(SCHEMA_PATH);

/** A suite title: the plain one with a schema, otherwise one that says why it is skipped. */
export const needsSchema = (title: string): string =>
  hasSchema ? title : `${title} (skipped: no schema.graphql, run \`yarn generate:graphql\`)`;

export interface CatalogSearch {
  schema: GraphQLSchema;
  search: SchemaSearch;
  /** Catalog operations the schema refused, with the reasons. */
  invalid: { name: string; errors: readonly string[] }[];
}

let cached: CatalogSearch | undefined;

/**
 * Search over the real schema with the catalog, built the way `createAgentSupport` builds it for
 * the server: what an agent sees is the mutations marked `@agent`, and every query and field but
 * those closed to agents.
 */
export function loadCatalogSearch(): CatalogSearch {
  if (cached) {
    return cached;
  }
  const schema = buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true });
  const invalid: CatalogSearch['invalid'] = [];
  const search = new SchemaSearch(schema, {
    isVisible: agentAccess(schema, {
      closedQueries: QUERIES_CLOSED_TO_AGENTS,
      closedFields: FIELDS_CLOSED_TO_AGENTS,
    }),
    synonyms,
    operations,
    notes,
    printedDirectives: ['agent'],
    onInvalidOperation: (name, errors) => invalid.push({ name, errors }),
  });
  cached = { schema, search, invalid };
  return cached;
}
