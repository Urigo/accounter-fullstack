import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATION_LIMIT_NAMES, type OperationLimitName } from '@accounter/yoga-plugin-agent-api';
import { DEFAULT_OPERATION_LIMITS } from '../operation-limit-defaults.js';
import {
  AGENT_CATALOG,
  FIRST_PARTY_SOURCES,
  graphqlTemplates,
  measureFirstPartyOperations,
  RELAY_ARTIFACTS,
} from './first-party-operations.js';

/**
 * Keeps the default operation limits clear of the operations this repo sends.
 *
 * The limits apply to every caller, the web app included, so a first-party operation that grows
 * past one breaks a screen in production. This measures all of them on every run and fails while
 * there is still room: at 60% of a default, not at 100%. When it fails, either slim the operation
 * it names or raise the default in `DEFAULT_OPERATION_LIMITS` (and `.env.template`) to about twice
 * the new largest.
 */

const REPO_ROOT = join(import.meta.dirname, '../../../../..');

/** The share of a default limit a first-party operation may use. */
const HEADROOM = 0.6;

/** What the defaults were calibrated not to go below; see `DEFAULT_OPERATION_LIMITS`. */
const FLOORS: Record<OperationLimitName, number> = {
  depth: 12,
  aliases: 30,
  rootFields: 20,
  fields: 1500,
};

const ENV_VARIABLES: Record<OperationLimitName, string> = {
  depth: 'GRAPHQL_MAX_DEPTH',
  aliases: 'GRAPHQL_MAX_ALIASES',
  rootFields: 'GRAPHQL_MAX_ROOT_FIELDS',
  fields: 'GRAPHQL_MAX_FIELDS',
};

describe('default operation limits', () => {
  const reports = measureFirstPartyOperations(REPO_ROOT);
  const reportOf = (source: string) => reports.find(report => report.source === source);

  it.each(FIRST_PARTY_SOURCES)('measures the operations of $name', source => {
    const report = reportOf(source.name)!;

    expect(report.problems, 'these documents could not be measured').toEqual([]);
    // Without this, a renamed folder or a new way of writing documents would leave nothing to
    // measure, and every check below would pass on an empty list.
    expect(
      report.operations.length,
      `found ${report.operations.length} operations under ${source.roots.join(', ')}, expected ` +
        `at least ${source.minOperations}. If they moved or are written another way now, update ` +
        'first-party-operations.ts.',
    ).toBeGreaterThanOrEqual(source.minOperations);
  });

  it('measures the operations of the agent catalog', () => {
    const report = reportOf(AGENT_CATALOG.name)!;

    expect(report.problems, 'these catalog operations could not be measured').toEqual([]);
    expect(report.operations.length).toBeGreaterThanOrEqual(AGENT_CATALOG.minOperations);
  });

  // The artifacts are git-ignored, so a fresh checkout has none and this is skipped: the Relay
  // source documents above are what must always be there. Where they exist (CI generates them),
  // the exact text Relay sends is held to the same limits below.
  it.skipIf(!reportOf(RELAY_ARTIFACTS.name))('reads the Relay artifacts that are there', () => {
    expect(reportOf(RELAY_ARTIFACTS.name)!.problems, 'these could not be measured').toEqual([]);
  });

  it.each(OPERATION_LIMIT_NAMES)(
    'leaves every first-party operation well under the default %s limit',
    name => {
      const limit = DEFAULT_OPERATION_LIMITS[name];
      const tooClose = reports
        .flatMap(report => report.operations)
        .filter(({ measurement }) => measurement[name] > limit * HEADROOM)
        .map(
          ({ operation, source, file, measurement }) =>
            `${operation} [${source}, ${file}]: ${name} = ${measurement[name]}, ` +
            `${Math.round((measurement[name] / limit) * 100)}% of the default limit of ${limit}`,
        );

      expect(
        tooClose,
        `These operations use more than ${HEADROOM * 100}% of the default ${name} limit ` +
          `(${ENV_VARIABLES[name]}=${limit}). Slim them, or raise the default to about twice the ` +
          'largest in DEFAULT_OPERATION_LIMITS (operation-limit-defaults.ts) and .env.template.',
      ).toEqual([]);
    },
  );

  it.each(OPERATION_LIMIT_NAMES)('keeps the default %s limit at or above its floor', name => {
    expect(DEFAULT_OPERATION_LIMITS[name]).toBeGreaterThanOrEqual(FLOORS[name]);
  });
});

describe('graphqlTemplates', () => {
  const texts = (source: string) =>
    graphqlTemplates('file.tsx', source).map(template => template.text.trim());

  it('finds a template marked with a GraphQL comment, on its line or the line before', () => {
    expect(
      texts(`
        export const A = /* GraphQL */ \`query A { a }\`;

        // eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
        /* GraphQL */ \`
          query B { b }
        \`;
      `),
    ).toEqual(['query A { a }', 'query B { b }']);
  });

  it('finds a template passed to graphql() or tagged graphql or gql', () => {
    expect(
      texts(`
        const A = graphql(\`query A { a }\`);
        const B = graphql\`query B { b }\`;
        const C = gql\`query C { c }\`;
      `),
    ).toEqual(['query A { a }', 'query B { b }', 'query C { c }']);
  });

  it('leaves other templates, strings and comments alone', () => {
    expect(
      texts(`
        // The \`graphql\` tag marks a document: graphql\`query Comment { a }\`.
        const url = \`\${base}/graphql\`;
        const text = 'graphql(\`query Text { a }\`)';
        const other = sql\`select 1\`;
      `),
    ).toEqual([]);
  });

  it('drops a fragment spliced in between definitions and flags one inside a selection', () => {
    const [spliced, nested] = graphqlTemplates(
      'file.ts',
      `
        const A = /* GraphQL */ \`
          query A { a { ...Fields } }
          \${FIELDS_FRAGMENT}
        \`;
        const B = /* GraphQL */ \`query B { b { \${FIELDS} } }\`;
      `,
    );

    expect(spliced.text.trim()).toBe('query A { a { ...Fields } }');
    expect(spliced.nestedInterpolation).toBe(false);
    expect(nested.nestedInterpolation).toBe(true);
  });
});
