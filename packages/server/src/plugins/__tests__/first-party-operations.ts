import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Kind,
  parse,
  visit,
  type DefinitionNode,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
} from 'graphql';
import * as ts from 'typescript/ast';
import { API } from 'typescript/sync';
import { afterAll } from 'vitest';
import { measureOperation, type OperationMeasurement } from '@accounter/yoga-plugin-agent-api';
import { operations as catalogOperations } from '../../agent/catalog/operations.js';

/**
 * TypeScript 7's parser runs in a separate process that `API` talks to; one is started on first use
 * and stopped when the importing test file is done.
 */
let typescript: API | undefined;
afterAll(() => typescript?.close());

/**
 * Finds and measures every GraphQL operation this repo sends to the server, for
 * `operation-limits-calibration.test.ts`.
 *
 * It reads the operations from source files, not from codegen output: the generated documents are
 * git-ignored, so a test that needed them would have nothing to measure on a fresh checkout. Each
 * source file is parsed with the TypeScript compiler and every GraphQL template in it is taken:
 * one marked with a GraphQL comment, passed to `graphql(...)`, or tagged `graphql` or `gql`. A
 * fragment is looked up by name among all the fragments of its source, as codegen and the Relay
 * compiler do, so it does not matter which file defines it or how it is spliced in.
 *
 * Relay is the one client whose requests are not its source documents. The compiler adds
 * selections (`id`, a connection's `cursor` and `pageInfo`), merges repeated ones, and writes a
 * query of its own for each `@refetchable` fragment. Those queries are rebuilt here from the
 * directive, so the source measurement covers every Relay operation, to within a few percent of
 * the fields it sends. Where the compiler's artifacts are present (they are in CI) the exact text
 * of each request is measured as well.
 */

/** Where one client keeps its documents. Paths are relative to the repo root. */
export type OperationSource = {
  /** How messages name it. */
  name: string;
  /** Directories searched, at any depth. */
  roots: string[];
  /** Directories under the roots that belong to another source. */
  skip?: string[];
  /** The fewest operations it must yield: a search that finds nothing must not pass. */
  minOperations: number;
  /** Relay documents: `@refetchable` fragments also yield the query Relay generates for them. */
  relay?: boolean;
  /**
   * Which templates are this source's, where two clients share a folder: the client keeps urql
   * documents behind a GraphQL comment and Relay's in `graphql` tags, beside the same components.
   * By default every GraphQL template is.
   */
  templates?: 'tagged' | 'untagged';
};

/**
 * Every package that sends GraphQL to the server. Each `src` is searched whole, so a document in a
 * new folder is measured without a change here. `minOperations` is a floor well under what each
 * had when it was set (109, 330, 21, 2 and 2), there to catch a search that went blind. The MCP
 * server sends few documents of its own: what it sends for an agent is mostly the operations of the
 * server's agent catalog, measured as `AGENT_CATALOG`.
 */
export const FIRST_PARTY_SOURCES: OperationSource[] = [
  {
    name: 'client (urql)',
    roots: ['packages/client/src'],
    templates: 'untagged',
    // Falls with every screen that moves to Relay (39 are left with the annual audit and the
    // contracts page moved); this source goes when urql does.
    minOperations: 10,
  },
  {
    name: 'client (Relay)',
    roots: ['packages/client/src'],
    templates: 'tagged',
    relay: true,
    minOperations: 200,
  },
  { name: 'scraper-app', roots: ['packages/scraper-app/src'], minOperations: 15 },
  {
    name: 'email-ingestion-gateway',
    roots: ['packages/email-ingestion-gateway/src'],
    minOperations: 2,
  },
  { name: 'mcp-server', roots: ['packages/mcp-server/src'], minOperations: 2 },
];

/**
 * The operations of the agent catalog (`src/agent/catalog/operations.ts`), which the MCP server sends
 * by name for an agent. They are strings in a list, not templates a search finds, so they are read
 * from the module. `minOperations` is a floor well under the 52 it had when it was set.
 */
export const AGENT_CATALOG = {
  name: 'agent catalog (sent by mcp-server)',
  file: 'packages/server/src/agent/catalog/operations.ts',
  minOperations: 40,
};

/** The Relay compiler's output: git-ignored, so measured only when it is there. */
export const RELAY_ARTIFACTS = {
  name: 'client (Relay artifacts)',
  directory: 'packages/client/src/relay/__generated__',
};

export type MeasuredOperation = {
  source: string;
  /** The operation's name, or where it is when it has none. */
  operation: string;
  /** Repo-relative path of the file that defines it, with the line where that is known. */
  file: string;
  measurement: OperationMeasurement;
};

export type SourceReport = {
  source: string;
  operations: MeasuredOperation[];
  /** Why the measurement cannot be trusted: a document that does not parse, an unknown fragment. */
  problems: string[];
};

/** Generated, vendored and test code: none of it is a document the app sends. */
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'build',
  'gql',
  '__generated__',
  '__tests__',
  '__mocks__',
]);
const SOURCE_FILE = /\.tsx?$/;
const NOT_APP_CODE = /\.(test|spec|stories|d)\.tsx?$/;

function sourceFiles(repoRoot: string, directory: string, skip: readonly string[]): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(repoRoot, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name) && !skip.includes(path)) {
        files.push(...sourceFiles(repoRoot, path, skip));
      }
    } else if (SOURCE_FILE.test(entry.name) && !NOT_APP_CODE.test(entry.name)) {
      files.push(path);
    }
  }
  return files.sort();
}

type GraphQLTemplate = {
  text: string;
  line: number;
  /** Written as a tagged template (`graphql\`…\``), rather than marked by a comment or a call. */
  tagged: boolean;
  /** An interpolation that is not between definitions, where dropping it would lose selections. */
  nestedInterpolation: boolean;
};

const GRAPHQL_TAGS = new Set(['graphql', 'gql']);
const GRAPHQL_COMMENT = /^\/\*\s*GraphQL\s*\*\/$/;

/** Every GraphQL template literal of a TypeScript file, with its interpolations left out. */
export function graphqlTemplates(fileName: string, source: string): GraphQLTemplate[] {
  // Cheap, and true for all but a few files: a GraphQL template has one of these next to it.
  if (!/graphql|gql/i.test(source)) {
    return [];
  }
  typescript ??= new API();
  // The parser wants an absolute name; the script kind is what the name used to tell it.
  const retained = typescript.createSourceFile(join('/', fileName), source, {
    scriptKind: fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  });
  try {
    return templatesIn(retained.sourceFile, source);
  } finally {
    retained.dispose();
  }
}

function templatesIn(sourceFile: ts.SourceFile, source: string): GraphQLTemplate[] {
  const templates: GraphQLTemplate[] = [];

  const isGraphQL = (node: ts.TemplateLiteral): boolean => {
    const { parent } = node;
    if (ts.isTaggedTemplateExpression(parent)) {
      return ts.isIdentifier(parent.tag) && GRAPHQL_TAGS.has(parent.tag.text);
    }
    // TypeScript files a comment on the line of the token before it (`= /* GraphQL */ \``) as
    // that token's trailing comment, and one on a line of its own as leading: look at both.
    const start = node.getFullStart();
    const marked = [
      ...(ts.getTrailingCommentRanges(source, start) ?? []),
      ...(ts.getLeadingCommentRanges(source, start) ?? []),
    ].some(range => GRAPHQL_COMMENT.test(source.slice(range.pos, range.end)));
    return (
      marked ||
      (ts.isCallExpression(parent) &&
        parent.arguments[0] === node &&
        ts.isIdentifier(parent.expression) &&
        GRAPHQL_TAGS.has(parent.expression.text))
    );
  };

  const walk = (node: ts.Node): void => {
    if (
      (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) &&
      isGraphQL(node)
    ) {
      let text = ts.isTemplateExpression(node) ? node.head.text : node.text;
      let nestedInterpolation = false;
      for (const span of ts.isTemplateExpression(node) ? node.templateSpans : []) {
        // An interpolation between definitions splices in another document (a fragment), which
        // is found on its own. One inside braces would be part of a selection.
        nestedInterpolation ||= count(text, '{') !== count(text, '}');
        text += ` ${span.literal.text}`;
      }
      const { parent } = node;
      templates.push({
        tagged: ts.isTaggedTemplateExpression(parent) && parent.template === node,
        text,
        line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        nestedInterpolation,
      });
    }
    node.forEachChild(walk);
  };
  walk(sourceFile);
  return templates;
}

const count = (text: string, char: string) => text.split(char).length - 1;

type Located<T extends DefinitionNode> = { node: T; file: string; line: number };

/** The operations and fragments in the GraphQL templates of a source's files. */
function collectDefinitions(repoRoot: string, source: OperationSource, problems: string[]) {
  const operations: Located<OperationDefinitionNode>[] = [];
  const fragments = new Map<string, Located<FragmentDefinitionNode>>();

  const files = source.roots.flatMap(root => {
    if (!existsSync(join(repoRoot, root))) {
      problems.push(`${root} does not exist: update FIRST_PARTY_SOURCES in this folder.`);
      return [];
    }
    return sourceFiles(repoRoot, root, source.skip ?? []);
  });
  for (const file of files) {
    const templates = graphqlTemplates(file, readFileSync(join(repoRoot, file), 'utf8')).filter(
      ({ tagged }) =>
        source.templates === undefined || tagged === (source.templates === 'tagged'),
    );
    for (const template of templates) {
      const where = `${file}:${template.line}`;
      if (template.nestedInterpolation) {
        problems.push(
          `${where}: a \${...} inside a selection cannot be measured. Splice in whole fragments ` +
            'only, or teach first-party-operations.ts to resolve it.',
        );
        continue;
      }
      let document: DocumentNode;
      try {
        document = parse(template.text, { noLocation: true });
      } catch (error) {
        problems.push(`${where}: not a GraphQL document (${(error as Error).message})`);
        continue;
      }
      for (const node of document.definitions) {
        if (node.kind === Kind.OPERATION_DEFINITION) {
          operations.push({ node, file, line: template.line });
        } else if (node.kind === Kind.FRAGMENT_DEFINITION) {
          const earlier = fragments.get(node.name.value);
          if (earlier && earlier.file !== file) {
            problems.push(
              `fragment ${node.name.value} is defined in both ${earlier.file} and ${file}: ` +
                'which one an operation spreads is ambiguous.',
            );
          }
          fragments.set(node.name.value, { node, file, line: template.line });
        }
      }
    }
  }
  return { operations, fragments };
}

/**
 * The query the Relay compiler writes for a `@refetchable` fragment: the fragment spread at the
 * root when it is on `Query`, else under `node(id:)`.
 */
function refetchQuery(fragment: FragmentDefinitionNode): OperationDefinitionNode | null {
  const directive = fragment.directives?.find(({ name }) => name.value === 'refetchable');
  const queryName = directive?.arguments?.find(({ name }) => name.value === 'queryName')?.value;
  if (queryName?.kind !== Kind.STRING) {
    return null;
  }
  const spread = `...${fragment.name.value}`;
  const selection =
    fragment.typeCondition.name.value === 'Query' ? spread : `node(id: $id) { id ${spread} }`;
  const [operation] = parse(`query ${queryName.value} { ${selection} }`, { noLocation: true })
    .definitions as [OperationDefinitionNode];
  return operation;
}

/** Fragment names an operation spreads, directly or through other fragments, that do not exist. */
function unknownFragments(
  operation: OperationDefinitionNode,
  fragments: ReadonlyMap<string, Located<FragmentDefinitionNode>>,
): string[] {
  const seen = new Set<string>();
  const unknown: string[] = [];
  const follow = (node: OperationDefinitionNode | FragmentDefinitionNode): void => {
    visit(node, {
      FragmentSpread(spread) {
        const name = spread.name.value;
        if (seen.has(name)) {
          return;
        }
        seen.add(name);
        const fragment = fragments.get(name);
        if (fragment) {
          follow(fragment.node);
        } else {
          unknown.push(name);
        }
      },
    });
  };
  follow(operation);
  return unknown;
}

function measureSource(repoRoot: string, source: OperationSource): SourceReport {
  const problems: string[] = [];
  const { operations, fragments } = collectDefinitions(repoRoot, source, problems);

  if (source.relay) {
    for (const fragment of fragments.values()) {
      const node = refetchQuery(fragment.node);
      if (node) {
        operations.push({ ...fragment, node });
      }
    }
  }

  const fragmentNodes = [...fragments.values()].map(({ node }) => node);
  const measured: MeasuredOperation[] = [];
  for (const { node, file, line } of operations) {
    const where = `${file}:${line}`;
    const operation = node.name?.value ?? `(anonymous at ${where})`;
    const unknown = unknownFragments(node, fragments);
    if (unknown.length) {
      problems.push(
        `${operation} (${where}) spreads ${unknown.join(', ')}, which no GraphQL template of ` +
          `${source.name} defines, so its size is unknown.`,
      );
      continue;
    }
    measured.push({
      source: source.name,
      operation,
      file: where,
      measurement: measureOperation({
        kind: Kind.DOCUMENT,
        definitions: [node, ...fragmentNodes],
      }),
    });
  }
  return { source: source.name, operations: measured, problems };
}

/** The request text of each Relay artifact, exactly as Relay sends it. `null` when there are none. */
function measureRelayArtifacts(repoRoot: string): SourceReport | null {
  const directory = join(repoRoot, RELAY_ARTIFACTS.directory);
  if (!existsSync(directory)) {
    return null;
  }
  const report: SourceReport = { source: RELAY_ARTIFACTS.name, operations: [], problems: [] };
  for (const name of readdirSync(directory).sort()) {
    // An operation's artifact carries its request as a JSON string; a fragment's has no `text`.
    const text = /^\s*"text": (".*"),?$/m.exec(readFileSync(join(directory, name), 'utf8'))?.[1];
    if (!text) {
      continue;
    }
    const file = `${RELAY_ARTIFACTS.directory}/${name}`;
    try {
      const document = parse(JSON.parse(text) as string, { noLocation: true });
      for (const definition of document.definitions) {
        if (definition.kind === Kind.OPERATION_DEFINITION) {
          report.operations.push({
            source: RELAY_ARTIFACTS.name,
            operation: definition.name?.value ?? `(anonymous in ${file})`,
            file,
            measurement: measureOperation(document, definition.name?.value),
          });
        }
      }
    } catch (error) {
      report.problems.push(`${file}: cannot read its request text (${(error as Error).message})`);
    }
  }
  return report;
}

/** Each operation of the agent catalog, as the MCP server sends it. */
function measureAgentCatalog(): SourceReport {
  const report: SourceReport = { source: AGENT_CATALOG.name, operations: [], problems: [] };
  for (const [index, { document }] of catalogOperations.entries()) {
    try {
      const parsed = parse(document, { noLocation: true });
      for (const definition of parsed.definitions) {
        if (definition.kind === Kind.OPERATION_DEFINITION) {
          const operation = definition.name?.value ?? `(anonymous, entry ${index})`;
          report.operations.push({
            source: AGENT_CATALOG.name,
            operation,
            file: AGENT_CATALOG.file,
            measurement: measureOperation(parsed, definition.name?.value),
          });
        }
      }
    } catch (error) {
      report.problems.push(`entry ${index}: does not parse (${(error as Error).message})`);
    }
  }
  return report;
}

export type FirstPartyDocument = {
  source: string;
  /** The operation's name, or where it is when it has none. */
  operation: string;
  /** Repo-relative path of the file that defines it, with the line where that is known. */
  file: string;
  type: OperationDefinitionNode['operation'];
  /** The operation with the fragments it spreads and no others: a document the server accepts. */
  document: DocumentNode;
};

/** The fragments an operation spreads, directly or through other fragments. */
function fragmentsOf(
  operation: OperationDefinitionNode,
  fragments: ReadonlyMap<string, Located<FragmentDefinitionNode>>,
): FragmentDefinitionNode[] {
  const used = new Map<string, FragmentDefinitionNode>();
  const follow = (node: OperationDefinitionNode | FragmentDefinitionNode): void => {
    visit(node, {
      FragmentSpread(spread) {
        const fragment = fragments.get(spread.name.value)?.node;
        if (fragment && !used.has(spread.name.value)) {
          used.set(spread.name.value, fragment);
          follow(fragment);
        }
      },
    });
  };
  follow(operation);
  return [...used.values()];
}

/**
 * The documents the web client sends, each one ready to execute: for a test that runs them
 * against the real schema, where the measurements above only count their fields.
 *
 * The urql documents are read from the source, as above. Relay's are read from the compiler's
 * artifacts, because a Relay source document is not what is sent: it carries directives only the
 * compiler knows, and arguments the compiler turns into variables. The artifacts are generated
 * (`yarn generate`) and git-ignored; without them this reports a problem instead of leaving
 * Relay's operations out.
 */
export function clientDocuments(repoRoot: string): {
  documents: FirstPartyDocument[];
  problems: string[];
} {
  const problems: string[] = [];
  const documents: FirstPartyDocument[] = [];

  const urql = FIRST_PARTY_SOURCES.find(({ name }) => name === 'client (urql)')!;
  const { operations, fragments } = collectDefinitions(repoRoot, urql, problems);
  for (const { node, file, line } of operations) {
    const where = `${file}:${line}`;
    const unknown = unknownFragments(node, fragments);
    if (unknown.length) {
      problems.push(`${node.name?.value ?? where} spreads unknown ${unknown.join(', ')}`);
      continue;
    }
    documents.push({
      source: urql.name,
      operation: node.name?.value ?? `(anonymous at ${where})`,
      file: where,
      type: node.operation,
      document: { kind: Kind.DOCUMENT, definitions: [node, ...fragmentsOf(node, fragments)] },
    });
  }

  const directory = join(repoRoot, RELAY_ARTIFACTS.directory);
  if (!existsSync(directory)) {
    problems.push(`${RELAY_ARTIFACTS.directory} does not exist: run \`yarn generate\` first.`);
    return { documents, problems };
  }
  for (const name of readdirSync(directory).sort()) {
    const text = /^\s*"text": (".*"),?$/m.exec(readFileSync(join(directory, name), 'utf8'))?.[1];
    if (!text) {
      continue;
    }
    const file = `${RELAY_ARTIFACTS.directory}/${name}`;
    try {
      const document = parse(JSON.parse(text) as string, { noLocation: true });
      for (const definition of document.definitions) {
        if (definition.kind === Kind.OPERATION_DEFINITION) {
          documents.push({
            source: RELAY_ARTIFACTS.name,
            operation: definition.name?.value ?? `(anonymous in ${file})`,
            file,
            type: definition.operation,
            document,
          });
        }
      }
    } catch (error) {
      problems.push(`${file}: cannot read its request text (${(error as Error).message})`);
    }
  }
  return { documents, problems };
}

/** Measures every first-party operation, one report per source. */
export function measureFirstPartyOperations(repoRoot: string): SourceReport[] {
  const reports = [
    ...FIRST_PARTY_SOURCES.map(source => measureSource(repoRoot, source)),
    measureAgentCatalog(),
  ];
  const artifacts = measureRelayArtifacts(repoRoot);
  return artifacts ? [...reports, artifacts] : reports;
}
