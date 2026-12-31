import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, type GraphQLDirective } from 'graphql';
import { describe, expect, it } from 'vitest';
import { agentApiDirectives } from '@accounter/yoga-plugin-agent-api';
import { hasSchema, needsSchema } from '../catalog/__tests__/catalog-search.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../../../../schema.graphql', import.meta.url));

/**
 * The server declares `@agent`, `@dryRun` and `@atomic` itself, in the agent module's type
 * definitions: codegen reads those files as text, so they cannot interpolate the SDL the plugin
 * package exports. This keeps the two declarations the same shape. The descriptions may differ:
 * the server's name its own systems.
 */
describe.skipIf(!hasSchema)(needsSchema('the agent directives the schema declares'), () => {
  const shapeOf = (directive: GraphQLDirective | undefined | null) =>
    directive && {
      locations: [...directive.locations].sort(),
      repeatable: directive.isRepeatable,
      args: directive.args.map(arg => ({
        name: arg.name,
        type: String(arg.type),
        defaultValue: arg.defaultValue,
      })),
    };

  it.each(['agent', 'dryRun', 'atomic'])('declares @%s as the plugin package does', name => {
    const served = buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true });
    const reference = buildSchema(`${agentApiDirectives}\ntype Query { ok: Boolean }`);

    expect(shapeOf(reference.getDirective(name))).toBeTruthy();
    expect(shapeOf(served.getDirective(name))).toEqual(shapeOf(reference.getDirective(name)));
  });
});
