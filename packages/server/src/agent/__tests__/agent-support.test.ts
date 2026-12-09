import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, parse } from 'graphql';
import { describe, expect, it } from 'vitest';
import { createAccounterAgentSupport } from '../../plugins/agent-plugins.js';
import { hasSchema, needsSchema } from '../catalog/__tests__/catalog-search.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../../../../schema.graphql', import.meta.url));

describe.skipIf(!hasSchema)(needsSchema('agent support: error hints'), () => {
  const load = () =>
    createAccounterAgentSupport(buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true }));

  it('gives the definition of the type an error is about', () => {
    const hint = load().hintFor('ChargeFilter');

    expect(hint).toContain('input ChargeFilter {');
    expect(() => parse(hint!)).not.toThrow();
  });

  it('gives a scalar as its format alone, without the fields that happen to use it', () => {
    const hint = load().hintFor('UUID');

    expect(hint).toMatch(/^"""[^"]+"""\nscalar UUID$/);
    expect(hint).not.toContain('type Query');
    expect(() => parse(hint!)).not.toThrow();
  });

  it('has no hint for a built-in scalar or for a name the schema does not have', () => {
    const support = load();

    expect(support.hintFor('String')).toBeNull();
    expect(support.hintFor('NoSuchType')).toBeNull();
  });
});
