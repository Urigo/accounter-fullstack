import { z } from 'zod';
import type { McpErrorCode } from '../errors/taxonomy.js';
import { ToolInputError } from '../errors/taxonomy.js';
import {
  ToolRegistry,
  type ToolDefinition,
  type ToolExecutionContext,
  type ToolResult,
} from '../tools/registry.js';
import { UpstreamError } from '../upstream/graphql-client.js';
import { ALL_BUSINESSES, resolveBusiness, scopeLabel } from './business.js';
import {
  combineEach,
  entriesPerRequest,
  printWithDirectives,
  readOperation,
  weighOperation,
  type OperationKind,
  type ReadOperation,
} from './document.js';
import { encodeResult, ResultTooLargeError, type ResultWindow } from './encode.js';
import { extractFiles } from './files.js';
import { imagesNote, liftImages } from './images.js';
import {
  describeReduction,
  partialListNote,
  reduceInputSchema,
  reduceResult,
  restOf,
} from './reduce.js';
import {
  CONFIRMATION_REQUIRED,
  renderConfirmation,
  renderErrors,
  taxonomyCodeOf,
  type Confirmation,
} from './render.js';
import {
  getNativeUpstream,
  UpstreamRefusal,
  type CatalogOperation,
  type GraphQLErrorEntry,
  type GraphQLResponse,
  type NativeUpstream,
} from './upstream.js';

/**
 * The schema-native tools: Accounter's GraphQL API, offered to an agent as it is.
 *
 * - `accounter_search` finds the part of the schema a task needs.
 * - `accounter_query` runs a query.
 * - `accounter_mutate` runs a mutation.
 * - `accounter_feedback` tells the team what was missing.
 *
 * There is no tool per capability, so nothing here has to be written, described and kept true
 * when the API grows: a new field is searchable and usable the moment it is in the schema. What
 * these tools add to plain GraphQL is what an agent needs and a browser does not: results as
 * compact text, a reduce step so totals are computed instead of read, batches in one call, and
 * the server's answers (errors with the definition they are about, previews, confirmations)
 * relayed in the tools' own terms.
 *
 * What an agent may do is not decided here. Authentication, tenancy, roles, which mutations
 * agents may call, operation limits, dry runs, atomicity and the confirmation of destructive
 * changes all belong to the GraphQL server, where every client is held to them.
 */

export const SEARCH_TOOL_NAME = 'accounter_search';
export const QUERY_TOOL_NAME = 'accounter_query';
export const MUTATE_TOOL_NAME = 'accounter_mutate';
export const FEEDBACK_TOOL_NAME = 'accounter_feedback';

/**
 * Characters of text a result may be. Claude's clients keep a result of more than about 50,000
 * characters out of the conversation (it is written to a file the model then has to page
 * through), so a result is cut to fit well under that and says how to get the rest.
 */
export const RESULT_BUDGET = 40_000;
export const MAX_EACH = 200;
const MAX_DOCUMENT_LENGTH = 30_000;
const MAX_SEARCH_BUDGET = 30_000;
/** Characters of ready-made operation documents a search result shows in full. */
const OPERATION_DOCUMENTS_BUDGET = 8000;

const graphqlOf = (context: ToolExecutionContext): NativeUpstream =>
  context.graphql ?? getNativeUpstream();

// ---------------------------------------------------------------------------
// Shared inputs
// ---------------------------------------------------------------------------

const businessInput = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe(
    'The business whose books this is about, by name or id. Needed only if the user has more than one (they are named in the server instructions).',
  );

const variablesInput = z
  .record(z.string(), z.unknown())
  .optional()
  .describe("Values for the operation's $variables.");

const operationInput = z
  .string()
  .min(1)
  .max(100)
  .optional()
  .describe('Name of a ready-made operation from accounter_search, instead of writing one.');

const eachInput = z
  .array(z.record(z.string(), z.unknown()))
  .min(1)
  .max(MAX_EACH)
  .optional()
  .describe(
    `Run the operation once per entry, in one call: each entry sets the $variables that differ ([{"id": "…"}, {"id": "…"}]); "variables" holds the ones they share. Up to ${MAX_EACH} entries. The result has one row per entry, in order.`,
  );

// ---------------------------------------------------------------------------
// Running an operation
// ---------------------------------------------------------------------------

interface LoadedOperation {
  read: ReadOperation;
  /** Set when the operation came from the server's catalog. */
  catalog?: CatalogOperation;
}

async function loadOperation(
  source: string | undefined,
  name: string | undefined,
  kind: OperationKind,
  context: ToolExecutionContext,
): Promise<LoadedOperation> {
  const field = kind === 'query' ? 'query' : 'mutation';
  if (source && name) {
    throw new ToolInputError(`Pass "${field}" or "operation", not both.`);
  }
  if (source) {
    return { read: readOperation(source, kind) };
  }
  if (!name) {
    throw new ToolInputError(
      `Pass "${field}" (a GraphQL ${field}) or "operation" (the name of a ready-made one from ${SEARCH_TOOL_NAME}).`,
    );
  }
  const graphql = graphqlOf(context);
  const catalog = await graphql.operation(name, context.upstream);
  if (!catalog) {
    const known = graphql.operationNames();
    throw new ToolInputError(
      `There is no ready-made operation named "${name}". ` +
        (known.length
          ? `There are: ${known.slice(0, 60).join(', ')}.`
          : `Find one with ${SEARCH_TOOL_NAME}, or write the ${field} yourself.`),
    );
  }
  if (catalog.kind !== kind) {
    throw new ToolInputError(
      `"${name}" is a ${catalog.kind}. Run it with ${catalog.kind === 'query' ? QUERY_TOOL_NAME : MUTATE_TOOL_NAME}.`,
    );
  }
  return { read: readOperation(catalog.document, kind), catalog };
}

type Transaction = NonNullable<NonNullable<GraphQLResponse['extensions']>['transaction']>;

interface RunOptions {
  kind: OperationKind;
  variables: Record<string, unknown>;
  each?: ReadonlyArray<Record<string, unknown>>;
  /** `dryRun` / `atomic`, added to the operation. */
  directives: readonly string[];
  confirm?: string;
}

interface RunResult {
  data: Record<string, unknown> | null;
  errors: GraphQLErrorEntry[];
  transactions: Transaction[];
  confirmation?: Confirmation;
  requests: number;
  /** For an `each` call: how many entries there were and how many were sent. */
  each?: { total: number; sent: number; stopped?: string; alike?: string };
}

const ENTRY_KEY = /^e(\d+)_(.+)$/;
/** Characters of a list or an object an `each` row is labelled with. */
const ENTRY_LABEL_LENGTH = 80;

/**
 * What an `each` row shows of the value its entry set, so the row says which entry it answers.
 * A plain value is shown as it is. A list or an object is shown as compact JSON, cut when long:
 * enough to tell the rows apart, and the caller has the whole value. A file is never echoed.
 */
function entryLabel(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  let hasFile = false;
  const text = JSON.stringify(value, (key, inner: unknown) => {
    if (key === '$file') {
      hasFile = true;
      return undefined;
    }
    return inner;
  });
  if (hasFile) {
    const name = /"name":"([^"]{1,60})"/.exec(JSON.stringify(value))?.[1];
    return name ? `(file ${name})` : '(file)';
  }
  return text.length > ENTRY_LABEL_LENGTH ? `${text.slice(0, ENTRY_LABEL_LENGTH - 1)}…` : text;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether the values are not all the same. A variable an entry does not set counts as a value. */
const differs = (values: readonly unknown[]) =>
  new Set(values.map(value => JSON.stringify(value) ?? 'undefined')).size > 1;

/**
 * What tells the entries of an `each` call apart: the variables that are not the same in all of
 * them, and inside a variable that is an object in every entry, its fields that are not. A row is
 * labelled with that, so the label is short and never the same for two different entries. A
 * single entry, and entries that are all alike, keep everything they set.
 */
export function distinguishingParts(
  entries: ReadonlyArray<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const names = [...new Set(entries.flatMap(entry => Object.keys(entry)))];
  const varying = names.filter(name => differs(entries.map(entry => entry[name])));
  if (!varying.length) {
    return entries.map(entry => ({ ...entry }));
  }
  const inner = new Map<string, string[]>();
  for (const name of varying) {
    const values = entries.map(entry => entry[name]);
    if (values.every(isPlainObject) && !values.some(value => '$file' in value)) {
      const fields = [...new Set(values.flatMap(value => Object.keys(value)))];
      inner.set(
        name,
        fields.filter(field => differs(values.map(value => value[field]))),
      );
    }
  }
  return entries.map(entry =>
    Object.fromEntries(
      varying
        .filter(name => name in entry)
        .map(name => {
          const value = entry[name];
          const fields = inner.get(name);
          return [
            name,
            fields && isPlainObject(value)
              ? Object.fromEntries(
                  fields.filter(field => field in value).map(field => [field, value[field]]),
                )
              : value,
          ];
        }),
    ),
  );
}

/**
 * What every entry of an `each` call set alike, by the path a label column would have: the part
 * `distinguishingParts` leaves out of the rows. Without it a row whose entry set nothing else
 * is labelled `{}` and reads as if it had no filter. Empty when the labels keep everything.
 */
export function sharedParts(
  entries: ReadonlyArray<Record<string, unknown>>,
): Array<[path: string, value: unknown]> {
  const names = [...new Set(entries.flatMap(entry => Object.keys(entry)))];
  const varying = new Set(names.filter(name => differs(entries.map(entry => entry[name]))));
  if (!varying.size) {
    return [];
  }
  const shared: Array<[string, unknown]> = [];
  for (const name of names) {
    const values = entries.map(entry => entry[name]);
    if (!varying.has(name)) {
      shared.push([name, values[0]]);
    } else if (values.every(isPlainObject) && !values.some(value => '$file' in value)) {
      for (const field of new Set(values.flatMap(value => Object.keys(value)))) {
        if (!differs(values.map(value => value[field]))) {
          shared.push([`${name}.${field}`, values[0]![field]]);
        }
      }
    }
  }
  return shared;
}

/** The line that says what `sharedParts` found, or nothing. */
function alikeLine(entries: ReadonlyArray<Record<string, unknown>>): string | undefined {
  const shared = sharedParts(entries);
  return shared.length
    ? `Same in every entry, so not repeated in the rows: ${shared
        .map(([path, value]) => `$.${path}=${String(entryLabel(value))}`)
        .join(', ')}`
    : undefined;
}

async function runOperation(
  read: ReadOperation,
  options: RunOptions,
  context: ToolExecutionContext,
): Promise<RunResult> {
  const graphql = graphqlOf(context);
  const send = async (
    document: Pick<ReadOperation, 'document'>,
    rawVariables: Record<string, unknown>,
  ): Promise<GraphQLResponse> => {
    const { variables, files } = extractFiles(rawVariables);
    return graphql.execute(
      {
        query: printWithDirectives(document, options.directives),
        variables,
        files,
        confirm: options.confirm,
        kind: options.kind,
        // An operation an agent composed can be as heavy as a report. The long budget costs
        // nothing when the answer is quick, and a short one would time a slow read out and
        // send it again.
        longRunning: true,
      },
      context.upstream,
    );
  };

  if (!options.each) {
    const response = await send(read, options.variables);
    return {
      data: response.data ?? null,
      errors: response.errors ?? [],
      transactions: response.extensions?.transaction ? [response.extensions.transaction] : [],
      confirmation: response.extensions?.confirmation,
      requests: 1,
    };
  }

  const entries = options.each;
  const perRequest = entriesPerRequest(weighOperation(read));
  const requests = Math.ceil(entries.length / perRequest);
  if (requests > 1 && options.directives.includes('atomic')) {
    throw new ToolInputError(
      `"atomic" needs every entry in one request, and one request holds ${perRequest} ${perRequest === 1 ? 'entry' : 'entries'} of this operation (the server limits an operation's size). ` +
        `Send at most ${perRequest} per call, or leave "atomic" out: each entry is then saved on its own.`,
    );
  }
  if (requests > 1 && options.confirm) {
    throw new ToolInputError(
      `A confirmation covers one request, and one request holds ${perRequest} ${perRequest === 1 ? 'entry' : 'entries'} of this operation. Send at most ${perRequest} per call.`,
    );
  }

  const rows: Array<Record<string, unknown>> = [];
  const labelled = distinguishingParts(entries);
  const errors: GraphQLErrorEntry[] = [];
  const transactions: Transaction[] = [];
  let confirmation: Confirmation | undefined;
  let stopped: string | undefined;
  let sent = 0;
  let made = 0;

  for (let start = 0; start < entries.length; start += perRequest) {
    const batch = entries.slice(start, start + perRequest);
    const combined = combineEach(read, batch, options.variables);
    let response: GraphQLResponse;
    try {
      response = await send(combined, combined.variables);
    } catch (error) {
      // A read that fails is repeated whole. A write that fails after earlier requests were
      // applied has to say exactly how far it got, or the agent sends those entries twice.
      if (options.kind === 'query' || start === 0) {
        throw error;
      }
      const reason = error instanceof Error ? error.message : String(error);
      stopped = `The request for entries ${start + 1}-${start + batch.length} failed: ${reason}`;
      break;
    }
    made += 1;
    for (const error of response.errors ?? []) {
      const match = ENTRY_KEY.exec(String(error.path?.[0] ?? ''));
      errors.push(
        match
          ? {
              ...error,
              path: [`entry ${start + Number(match[1])}: ${match[2]}`, ...error.path!.slice(1)],
            }
          : error,
      );
    }
    if (response.extensions?.transaction) {
      transactions.push(response.extensions.transaction);
    }
    if (response.extensions?.confirmation) {
      if (requests > 1) {
        throw new ToolInputError(
          `This mutation is destructive, so it is previewed and confirmed one request at a time, and one request holds ${perRequest} ${perRequest === 1 ? 'entry' : 'entries'} of it. Nothing was applied. Send at most ${perRequest} per call.`,
        );
      }
      confirmation = response.extensions.confirmation;
    }
    if (!response.data) {
      // The operation itself was refused, and every later request is the same operation.
      break;
    }
    for (const index of batch.keys()) {
      const row: Record<string, unknown> = {};
      const labels = Object.entries(labelled[start + index]!).map(([name, value]) => [
        name,
        entryLabel(value),
      ]);
      if (labels.length) {
        row['$'] = Object.fromEntries(labels);
      }
      for (const { key, original } of combined.keys[index]!) {
        row[original] = response.data![key] ?? null;
      }
      rows.push(row);
    }
    sent += batch.length;
  }

  return {
    data: rows.length || !errors.length ? { each: rows } : null,
    errors,
    transactions,
    confirmation,
    requests: made,
    each: { total: entries.length, sent, stopped, alike: alikeLine(entries) },
  };
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

interface ResultMeta {
  operation: string | null;
  rootFields: string[];
  requests: number;
  eachCount?: number;
  reduced?: boolean;
  windowed?: boolean;
  /** Pictures sent with the text. */
  images?: number;
  resultChars: number;
  graphqlErrorCodes?: string[];
  dryRun?: boolean;
  atomic?: boolean;
  confirmed?: boolean;
  confirmationRequested?: boolean;
}

/** A result whose text is the answer. `structuredContent` here is for the usage log only. */
function textResult(text: string, meta: Partial<ResultMeta>, error?: McpErrorCode): ToolResult {
  return {
    content: [{ type: 'text', text }],
    ...(error ? { isError: true } : {}),
    structuredContent: {
      ...(error ? { code: error } : {}),
      meta: { ...meta, resultChars: text.length },
    },
  };
}

function observeMeta(_input: unknown, result: ToolResult) {
  const meta = (result.structuredContent as { meta?: Record<string, unknown> } | undefined)?.meta;
  return meta ? { fields: meta } : {};
}

/** Names the businesses a result covers when it covers more than one. */
function scopeLine(context: ToolExecutionContext): string | null {
  const ids = context.readScope.memberBusinessIds;
  return ids.length > 1 ? `Businesses covered: ${scopeLabel(context.auth, ids)}.` : null;
}

const EACH_NAMES_NOTE =
  'In an "each" call the server sees one combined operation: `e4_field` is `field` of entry 4, and `$name_4` is the variable `name` of entry 4.';

function errorsSection(errors: readonly GraphQLErrorEntry[], each: boolean, partial: boolean) {
  const rendered = renderErrors(errors);
  const lines = [partial ? 'Errors (the rest of the result follows):' : 'Errors:', rendered.text];
  if (each && errors.some(error => /\be\d+_|\$\w+_\d+\b/.test(error.message))) {
    lines.push('', EACH_NAMES_NOTE);
  }
  return { text: lines.join('\n'), codes: rendered.codes };
}

function continuation(window: ResultWindow, tool: 'query' | 'mutate'): string {
  if (window.from > window.to) {
    return `There are no rows from ${window.from} on: ${window.path} has ${window.total}.`;
  }
  if (window.to >= window.total) {
    return `Rows ${window.from}-${window.to} of ${window.total} of ${window.path} are shown: these are the last.`;
  }
  const shown = `Rows ${window.from}-${window.to} of ${window.total} of ${window.path} are shown: the rest did not fit.`;
  return tool === 'query'
    ? `${shown} For the next rows, repeat this call with "offset": ${window.to}. To get the answer in one call instead, narrow the query (a filter, fewer fields) or use "reduce".`
    : `${shown} The change itself covered all of them. Read the rest with ${QUERY_TOOL_NAME}.`;
}

// ---------------------------------------------------------------------------
// accounter_search
// ---------------------------------------------------------------------------

const searchInput = z.object({
  intents: z
    .array(z.string().min(1).max(400))
    .max(8)
    .optional()
    .describe(
      'What you need, in plain words, one need per entry: ["charges that are missing an invoice", "VAT report for a month"].',
    ),
  coordinates: z
    .array(z.string().min(1).max(200))
    .max(40)
    .optional()
    .describe(
      'Definitions to look up by name: "Charge", "Query.allCharges", "ChargeFilter", "operation:<name>". Use it to open a type an earlier result mentioned.',
    ),
  budget: z
    .number()
    .int()
    .min(1000)
    .max(MAX_SEARCH_BUDGET)
    .optional()
    .describe(
      'The most characters to return, across operations, notes and schema. Default 5000, plus 3000 for each intent after the first. Definitions named in "coordinates" are always included, and so is the best match of each intent with what it takes, so an answer can run over. Raise it when a result says it left descriptions out and you need them.',
    ),
});

export const searchTool: ToolDefinition<typeof searchInput> = {
  name: SEARCH_TOOL_NAME,
  title: 'Search the Accounter API',
  description:
    "Find what Accounter's GraphQL API offers for a task. Say what you need in plain words and get back the matching part of the schema as GraphQL SDL (types, fields and arguments with their descriptions), ready-made operations you can run by name, and notes on how the accounting data fits together. " +
    `Call it before you write a query or mutation: field names cannot be guessed. Then run what you found with ${QUERY_TOOL_NAME} or ${MUTATE_TOOL_NAME}.`,
  inputSchema: searchInput,
  policy: { requiresBusinessScope: false, dataClassification: 'public' },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  textOnly: true,
  observe: observeMeta,
  handler: async (input, context) => {
    const intents = (input.intents ?? []).map(intent => intent.trim()).filter(Boolean);
    const coordinates = (input.coordinates ?? []).map(value => value.trim()).filter(Boolean);
    if (!intents.length && !coordinates.length) {
      throw new ToolInputError(
        'Pass "intents" (what you need, in plain words) or "coordinates" (definitions to look up by name).',
      );
    }
    const found = await graphqlOf(context).search(
      { q: intents, coordinates, budget: input.budget },
      context.upstream,
    );

    const sections: string[] = [];
    if (found.operations.length) {
      const lines = [
        '# Ready-made operations',
        `Run one by name: {"operation": "<name>", "variables": {…}} with ${QUERY_TOOL_NAME} (queries) or ${MUTATE_TOOL_NAME} (mutations). Or adapt its document: for the other fields of a type it returns, look the type up with "coordinates".`,
      ];
      let shown = 0;
      for (const operation of found.operations) {
        lines.push(
          '',
          `## ${operation.name} (${operation.kind})`,
          operation.description.trim(),
          operation.variables ? `variables: ${operation.variables}` : 'variables: none',
        );
        // The document may open with the same description as a GraphQL description block.
        const document = operation.document.replace(/^\s*"""[\s\S]*?"""\s*/, '').trim();
        if (shown + document.length <= OPERATION_DOCUMENTS_BUDGET) {
          shown += document.length;
          lines.push(document);
        } else {
          lines.push(`document: look it up with coordinates ["operation:${operation.name}"]`);
        }
      }
      sections.push(lines.join('\n'));
    }
    if (found.related?.length) {
      sections.push(
        [
          `# ${found.operations.length ? 'Other operations' : 'Operations'} that may fit`,
          'Each runs by name like the ones above; for its document, look it up with coordinates ["operation:<name>"].',
          ...found.related.map(
            operation =>
              `- ${operation.name}(${operation.variables}) (${operation.kind}): ${operation.summary}`,
          ),
        ].join('\n'),
      );
    }
    if (found.notes.length) {
      sections.push(
        ['# Notes', ...found.notes.map(note => `## ${note.title}\n${note.body.trim()}`)].join(
          '\n\n',
        ),
      );
    }
    if (found.sdl) {
      sections.push(`# Schema\n${found.sdl.trim()}`);
      if (found.detail) {
        sections.push(
          (found.detail === 'names'
            ? 'To fit, the schema above is names and types: a description is kept only for what matched or was named, in a sentence.'
            : 'To fit, the schema above describes arguments and input fields only: what returned types say about their fields was left out, and fields that only lead to another object are named in the "more fields" comments.') +
            ' For a definition in full, look it up with "coordinates", or raise "budget".',
        );
      }
    }
    if (found.omitted?.length) {
      sections.push(
        `Also matched, not shown: ${found.omitted.join(', ')}. Look one up with "coordinates".`,
      );
    }
    if (found.unknown.length) {
      sections.push(
        `Not in the schema: ${found.unknown.join(', ')}. Names are case-sensitive; search by intent to find the right one.`,
      );
    }
    if (!found.sdl && !found.operations.length && !found.notes.length) {
      sections.push(
        'Nothing matched. Say it in other words (the accounting term for the thing, or what you would do with it), or open a root type with coordinates ["Query"] or ["Mutation"]. ' +
          `If the API cannot do what the task needs, say so with ${FEEDBACK_TOOL_NAME}.`,
      );
    }
    return textResult(sections.join('\n\n'), {
      operation: null,
      rootFields: [],
      requests: 1,
    });
  },
};

// ---------------------------------------------------------------------------
// accounter_query
// ---------------------------------------------------------------------------

const queryInput = z.object({
  query: z
    .string()
    .min(1)
    .max(MAX_DOCUMENT_LENGTH)
    .optional()
    .describe('One GraphQL query (with any fragments it uses). Select only the fields you need.'),
  operation: operationInput,
  variables: variablesInput,
  business: businessInput.describe(
    `The business whose books to read, by name or id; "${ALL_BUSINESSES}" reads across all of the user's businesses. Needed only if the user has more than one (they are named in the server instructions).`,
  ),
  each: eachInput,
  reduce: reduceInputSchema
    .optional()
    .describe(
      'Filter, group and total one list of the result before it is returned, so you get the answer and not the rows. Use it for every count, sum and per-group breakdown.',
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('Continue a result that was cut: the row number its last line named.'),
  format: z
    .enum(['table', 'json'])
    .optional()
    .describe(
      '"json" returns the result as JSON instead of the compact text. Costs about twice the tokens.',
    ),
});

type QueryInput = z.infer<typeof queryInput>;

export const queryTool: ToolDefinition<typeof queryInput> = {
  name: QUERY_TOOL_NAME,
  title: 'Read from Accounter',
  description:
    `Read from Accounter with a GraphQL query: one you write from what ${SEARCH_TOOL_NAME} returned, or a ready-made operation by name. ` +
    'The result is compact text: `path: value` lines, and one table per list (columns named once, `|` between cells, an empty cell is null). ' +
    'A list too long to fit is cut, and the result says which rows it shows and how to get the next ones. ' +
    'An error comes back with the definition of the type it is about: fix the query and send it again.',
  inputSchema: queryInput,
  policy: { requiresBusinessScope: true, dataClassification: 'sensitive' },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  textOnly: true,
  scopeOf: (input, auth) => resolveBusiness(auth, input.business, { write: false }),
  observe: observeMeta,
  handler: runQuery,
};

async function runQuery(input: QueryInput, context: ToolExecutionContext): Promise<ToolResult> {
  const { read } = await loadOperation(input.query, input.operation, 'query', context);
  const run = await runOperation(
    read,
    { kind: 'query', variables: input.variables ?? {}, each: input.each, directives: [] },
    context,
  );
  const meta: Partial<ResultMeta> = {
    operation: read.name,
    rootFields: read.rootFields.slice(0, 20),
    requests: run.requests,
    eachCount: input.each?.length,
  };

  const parts: string[] = [];
  const scope = scopeLine(context);
  if (scope) {
    parts.push(scope);
  }
  let codes: string[] = [];
  if (run.errors.length) {
    const section = errorsSection(run.errors, !!input.each, !!run.data);
    codes = section.codes;
    parts.push(section.text);
  }
  if (!run.data) {
    return textResult(
      parts.join('\n\n'),
      { ...meta, graphqlErrorCodes: codes },
      taxonomyCodeOf(codes),
    );
  }

  if (run.each?.alike) {
    parts.push(run.each.alike);
  }
  const lifted = liftImages(run.data);
  const pictures = imagesNote(lifted);
  if (pictures) {
    parts.push(pictures);
  }
  const answer = lifted.data as Record<string, unknown>;
  let data: unknown = answer;
  if (input.reduce) {
    const reduced = reduceResult(answer, input.reduce);
    const partial = partialListNote(answer, input.reduce.from);
    if (partial) {
      parts.push(partial);
    }
    parts.push(describeReduction(input.reduce, reduced));
    // What the query selected next to the list (a count, the page info, another list) stays.
    data = {
      ...restOf(answer, input.reduce.from),
      [input.reduce.from]: reduced.rows,
    };
  }

  const used = parts.reduce((total, part) => total + part.length + 2, 0);
  try {
    const encoded = encodeResult(data, {
      budget: Math.max(RESULT_BUDGET - used - 400, 2000),
      offset: input.offset,
      format: input.format,
    });
    parts.push(encoded.text);
    if (encoded.window) {
      parts.push(continuation(encoded.window, 'query'));
    }
    const result = textResult(parts.join('\n\n'), {
      ...meta,
      reduced: !!input.reduce,
      windowed: !!encoded.window,
      images: lifted.images.length || undefined,
      graphqlErrorCodes: codes.length ? codes : undefined,
    });
    return { ...result, content: [...result.content, ...lifted.images] };
  } catch (error) {
    if (!(error instanceof ResultTooLargeError)) {
      throw error;
    }
    throw new ToolInputError(
      error.listPath
        ? `One row of ${error.listPath} is ${error.size} characters, more than a result can carry (${error.budget}). Select fewer fields, or use "reduce" to get totals instead of rows.`
        : `The result is ${error.size} characters, more than a result can carry (${error.budget}), and it has no list that could be cut. Select fewer fields.`,
    );
  }
}

// ---------------------------------------------------------------------------
// accounter_mutate
// ---------------------------------------------------------------------------

const mutateInput = z.object({
  mutation: z
    .string()
    .min(1)
    .max(MAX_DOCUMENT_LENGTH)
    .optional()
    .describe(
      'One GraphQL mutation (with any fragments it uses). Select what you want to see of the result.',
    ),
  operation: operationInput,
  variables: variablesInput.describe(
    'Values for the operation\'s $variables. A file goes where the Upload value belongs, as {"$file": {"name": "invoice.pdf", "type": "application/pdf", "base64": "…"}} (up to 256KB each). ' +
      'For a file on disk over a few KB, if you have a shell, upload it with createDocumentUploadTarget and curl instead, and attach its fileUrl.',
  ),
  business: businessInput.describe(
    'The business to change, by name or id. Needed only if the user has more than one (they are named in the server instructions).',
  ),
  each: eachInput,
  dryRun: z
    .boolean()
    .optional()
    .describe('Run it, return the result, and roll everything back. Nothing is saved.'),
  atomic: z
    .boolean()
    .optional()
    .describe(
      'All or nothing: if any field or entry fails, every change of this call is rolled back.',
    ),
  confirm: z
    .string()
    .min(1)
    .max(500)
    .optional()
    .describe(
      'The confirmation token a previous call returned for this same destructive change, once the user agreed to it.',
    ),
});

type MutateInput = z.infer<typeof mutateInput>;

export const mutateTool: ToolDefinition<typeof mutateInput> = {
  name: MUTATE_TOOL_NAME,
  title: 'Change data in Accounter',
  description:
    `Change data in Accounter with a GraphQL mutation: one you write from what ${SEARCH_TOOL_NAME} returned, or a ready-made operation by name. Only mutations the schema marks @agent are available. ` +
    'The first line of the result says what happened: applied, previewed, rolled back, or waiting for confirmation. ' +
    'A destructive mutation (@agent(destructive: true): a delete, a merge, a lock or anything else that cannot be put back) is not applied the first time. You get a preview and a token; tell the user what will change, and repeat the call with "confirm" once they agree. ' +
    'Without "atomic", each mutation field and each entry is saved on its own, in order.',
  inputSchema: mutateInput,
  // No role list here on purpose: which role may run which mutation is the GraphQL server's rule,
  // per mutation, and a second copy of it in this adapter could only be wrong or stale.
  policy: { requiresBusinessScope: true, dataClassification: 'sensitive', mutating: true },
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    // Some mutations reach other systems (an invoicing provider, file storage, email).
    openWorldHint: true,
  },
  textOnly: true,
  scopeOf: (input, auth) => {
    const scope = resolveBusiness(auth, input.business, { write: true });
    // A caller with one business needs no narrowing; the policy then sees that one.
    return scope ?? (auth.memberships.length === 1 ? undefined : []);
  },
  observe: observeMeta,
  handler: runMutation,
};

async function runMutation(input: MutateInput, context: ToolExecutionContext): Promise<ToolResult> {
  const { read } = await loadOperation(input.mutation, input.operation, 'mutation', context);
  const directives = [...(input.dryRun ? ['dryRun'] : []), ...(input.atomic ? ['atomic'] : [])];
  const meta: Partial<ResultMeta> = {
    operation: read.name,
    rootFields: read.rootFields.slice(0, 20),
    eachCount: input.each?.length,
    dryRun: !!input.dryRun,
    atomic: !!input.atomic,
    confirmed: !!input.confirm,
  };

  let run: RunResult;
  try {
    run = await runOperation(
      read,
      {
        kind: 'mutation',
        variables: input.variables ?? {},
        each: input.each,
        directives,
        confirm: input.dryRun ? undefined : input.confirm,
      },
      context,
    );
  } catch (error) {
    if (
      error instanceof UpstreamError &&
      !(error instanceof UpstreamRefusal) &&
      error.code !== 'TIMEOUT_ERROR'
    ) {
      // The request got no usable answer. Whether it was applied is not known, and saying
      // "failed" would invite sending it again. (A timeout already says so, and a refusal is an
      // answer: nothing ran.)
      throw new UpstreamError(
        error.code,
        `${error.message}. Whether the change was applied is not known: read the data back before sending it again.`,
        false,
      );
    }
    throw error;
  }
  meta.requests = run.requests;

  const confirmationRequired = run.errors.some(
    error => error.extensions?.code === CONFIRMATION_REQUIRED,
  );
  const shownErrors = run.errors.filter(error => error.extensions?.code !== CONFIRMATION_REQUIRED);
  const parts: string[] = [];
  let failed: McpErrorCode | undefined;
  let codes: string[] = [];

  const dry = run.transactions.find(transaction => transaction.mode === 'dryRun');
  const atomic = run.transactions.find(transaction => transaction.mode === 'atomic');
  if (confirmationRequired && run.confirmation) {
    parts.push(
      `NOT APPLIED YET.\n${renderConfirmation(run.confirmation, !!dry, saysOnlyYesOrNo(run.data))}`,
    );
    meta.confirmationRequested = true;
  } else if (dry) {
    parts.push(
      'PREVIEW ONLY (dry run): nothing was saved. An id it shows for a record it would create is not kept: the real call gives that record another.' +
        (run.confirmation
          ? `\nThis change is destructive. To apply it once the user agrees, repeat the call with the same arguments, without "dryRun" and with "confirm": "${run.confirmation.token}".`
          : ''),
    );
    meta.confirmationRequested = !!run.confirmation;
  } else if (atomic) {
    if (atomic.committed) {
      parts.push('APPLIED: every change of this call was saved together.');
    } else {
      const names = (atomic.failed ?? []).map(name => {
        const match = ENTRY_KEY.exec(name);
        return match ? `entry ${match[1]}: ${match[2]}` : name;
      });
      parts.push(
        `ROLLED BACK: nothing was saved${names.length ? `, because this failed: ${names.join(', ')}` : ''}.`,
      );
      failed = 'UPSTREAM_ERROR';
    }
  } else if (!run.data) {
    const ranPartly = shownErrors.some(error => error.path?.length);
    parts.push(
      ranPartly
        ? 'FAILED PART-WAY. Mutation fields run in order and each saves on its own, so the ones before the failure may have been saved: read the data back before sending this again. Use "atomic" to make a call all-or-nothing.'
        : 'NOT APPLIED: the operation did not run.',
    );
    failed = 'UPSTREAM_ERROR';
  } else if (shownErrors.length || run.each?.stopped) {
    parts.push('PARTLY APPLIED: what has an error below was not saved; everything else was.');
  } else {
    parts.push(
      run.each
        ? `APPLIED: ${run.each.sent} ${run.each.sent === 1 ? 'entry' : 'entries'}.`
        : 'APPLIED.',
    );
  }

  if (run.each && run.each.sent < run.each.total && !confirmationRequired) {
    parts.push(
      [
        run.each.stopped,
        `Entries ${run.each.sent + 1}-${run.each.total} were not applied` +
          (run.each.stopped
            ? `; the first of them may have been (its request got no answer). Read the data back before sending them again.`
            : '.'),
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  if (shownErrors.length) {
    const section = errorsSection(shownErrors, !!input.each, !!run.data);
    codes = section.codes;
    parts.push(section.text);
    failed &&= taxonomyCodeOf(codes);
  }

  if (run.data) {
    if (run.each?.alike) {
      parts.push(run.each.alike);
    }
    const used = parts.reduce((total, part) => total + part.length + 2, 0);
    try {
      const encoded = encodeResult(run.data, {
        budget: Math.max(RESULT_BUDGET - used - 400, 2000),
      });
      parts.push(encoded.text);
      if (encoded.window) {
        parts.push(continuation(encoded.window, 'mutate'));
        meta.windowed = true;
      }
    } catch (error) {
      if (!(error instanceof ResultTooLargeError)) {
        throw error;
      }
      // The change is made (or previewed) either way; only its echo does not fit.
      parts.push(
        `The result is too large to show (${error.size} characters). That does not change what happened above. Select fewer fields in the mutation, or read the data with ${QUERY_TOOL_NAME}.`,
      );
    }
  }

  return textResult(
    parts.join('\n\n'),
    { ...meta, graphqlErrorCodes: codes.length ? codes : undefined },
    failed,
  );
}

/**
 * Whether a result says nothing of the record it is about: it holds only true, false, null and
 * ids, which is the answer of a delete (`true`, `{ success: true }`, `{ id }`).
 */
function saysOnlyYesOrNo(data: unknown): boolean {
  const bare = (value: unknown, key: string): boolean => {
    if (value === null || typeof value === 'boolean') {
      return true;
    }
    if (typeof value === 'string') {
      return /^(id|__typename)$|Ids?$|ID$/.test(key);
    }
    if (Array.isArray(value)) {
      return value.every(item => bare(item, key));
    }
    // `$` is the label of an "each" row: what the caller sent, not what the server answered.
    return (
      typeof value === 'object' &&
      Object.entries(value).every(([name, inner]) => name === '$' || bare(inner, name))
    );
  };
  return data !== null && data !== undefined && bare(data, '');
}

// ---------------------------------------------------------------------------
// accounter_feedback
// ---------------------------------------------------------------------------

const FEEDBACK_KINDS = [
  'BUG',
  'MISSING_CAPABILITY',
  'CONFUSING',
  'INEFFICIENT',
  'IDEA',
  'PRAISE',
] as const;

const feedbackInput = z.object({
  kind: z
    .enum(FEEDBACK_KINDS)
    .describe(
      'BUG: a wrong result or an error that should not happen. MISSING_CAPABILITY: the task needed a field, filter, mutation or report the API does not have. CONFUSING: a name, description, error or result shape that led you the wrong way. INEFFICIENT: a task that took too many calls or too much data. IDEA: any other suggestion. PRAISE: something that worked well and should stay.',
    ),
  summary: z.string().min(1).max(500).describe('One sentence: what should change.'),
  details: z
    .string()
    .max(8000)
    .optional()
    .describe(
      'What you tried, what happened, and what would have helped. No financial or personal data.',
    ),
  subject: z
    .string()
    .max(200)
    .optional()
    .describe(
      'What it is about: a schema coordinate (Query.allCharges), an operation name or a tool name.',
    ),
  agentName: z.string().max(100).optional().describe('Your model or client name, if you know it.'),
});

const SUBMIT_FEEDBACK = /* GraphQL */ `
  mutation SubmitAgentFeedback($input: AgentFeedbackInput!) {
    submitAgentFeedback(input: $input) {
      id
      status
    }
  }
`;

export const feedbackTool: ToolDefinition<typeof feedbackInput> = {
  name: FEEDBACK_TOOL_NAME,
  title: 'Send feedback to the Accounter team',
  description:
    'Tell the people who build Accounter what would make this API better for agents: a bug, something the task needed and the API does not have, a description that misled you, a task that took too many calls. ' +
    'Send it whenever something was harder than it should have been, without being asked; it takes one call. ' +
    "Describe the problem, never the user's data: no amounts, names or documents.",
  inputSchema: feedbackInput,
  // It writes, but only a note to the team: no accounting data. So it is not behind the switch
  // that hides the tools that change the books, and it is offered on a read-only deployment too.
  policy: { requiresBusinessScope: true, dataClassification: 'business' },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  textOnly: true,
  observe: (input, result) => ({
    fields: { ...observeMeta(input, result).fields, feedbackKind: input.kind },
    counters: [['agent_feedback', input.kind]],
  }),
  handler: async (input, context) => {
    const response = await graphqlOf(context).execute(
      {
        query: SUBMIT_FEEDBACK,
        variables: {
          input: {
            kind: input.kind,
            summary: input.summary,
            ...(input.details ? { details: input.details } : {}),
            ...(input.subject ? { subject: input.subject } : {}),
            ...(input.agentName ? { agentName: input.agentName } : {}),
          },
        },
        kind: 'mutation',
      },
      context.upstream,
    );
    const saved = response.data?.['submitAgentFeedback'] as { id?: string } | null | undefined;
    if (!saved?.id) {
      const rendered = renderErrors(response.errors ?? []);
      return textResult(
        `The feedback was not saved.\n${rendered.text || 'The server gave no reason.'}`,
        { operation: 'SubmitAgentFeedback', rootFields: ['submitAgentFeedback'], requests: 1 },
        taxonomyCodeOf(rendered.codes),
      );
    }
    return textResult(`Thank you. Saved as feedback ${saved.id}; the Accounter team reads these.`, {
      operation: 'SubmitAgentFeedback',
      rootFields: ['submitAgentFeedback'],
      requests: 1,
    });
  },
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/** The tools this server has, in the order a model should meet them: find, read, change, report. */
export const nativeToolRegistry = new ToolRegistry();
nativeToolRegistry.register(searchTool);
nativeToolRegistry.register(queryTool);
nativeToolRegistry.register(mutateTool);
nativeToolRegistry.register(feedbackTool);
