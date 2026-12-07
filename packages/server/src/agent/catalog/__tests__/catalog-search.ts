import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, type GraphQLSchema } from 'graphql';
import { agentDirectiveOfMutation } from '../../agent-directive.js';
import { SchemaSearch } from '../../schema-search/schema-search.js';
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
 * Search over the real schema with the catalog, built the way `agent-support.ts` builds it for
 * the server: what an agent sees is every query, and the mutations marked `@agent`.
 */
export function loadCatalogSearch(): CatalogSearch {
  if (cached) {
    return cached;
  }
  const schema = buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true });
  const mutationTypeName = schema.getMutationType()?.name;
  const invalid: CatalogSearch['invalid'] = [];
  const search = new SchemaSearch(schema, {
    isVisible: ({ typeName, fieldName }) =>
      typeName !== mutationTypeName || !!agentDirectiveOfMutation(schema, fieldName),
    synonyms,
    operations,
    notes,
    printedDirectives: ['agent'],
    onInvalidOperation: (name, errors) => invalid.push({ name, errors }),
  });
  cached = { schema, search, invalid };
  return cached;
}
