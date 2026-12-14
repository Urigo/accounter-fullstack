#!/usr/bin/env node
// A small client for the GraphQL server of a local Accounter stack (`yarn workspace @accounter/server dev`), for the
// work the deployed MCP connector cannot do: a local database, code that is not deployed yet.
//
//   node gql.mjs token set [--kind jwt|api-key|dev] [<token>]   store the token (or read it from stdin)
//   node gql.mjs token show | clear
//   node gql.mjs whoami                                         who the token is, and its businesses
//   node gql.mjs search <intent>... [--coordinate C]... [--budget N]   the running server's schema search
//   node gql.mjs sdl <Coordinate>... [--expand]                 definitions from local schema.graphql
//   node gql.mjs sdl --find <regex> [--in-descriptions]         root fields and types by name
//   node gql.mjs validate <file|-> | --doc '<operation>'        check an operation against local schema.graphql
//   node gql.mjs run <file|-> | --doc '<operation>' [options]   send a query or mutation
//
// run options:
//   --vars '<json>' | --vars-file <file>   variables
//   --dry-run          add @dryRun to the mutation: runs it, returns the result, rolls back
//   --atomic           add @atomic: all root fields or none
//   --confirm <token>  apply a destructive mutation previewed earlier (X-Agent-Confirm)
//   --scope <id,...>   X-Business-Scope: read (and write) as these of the caller's businesses
//   --no-agent         omit X-Agent-Client: the request is the user's own, not an agent's (see SKILL.md)
//   --no-validate      skip the check against local schema.graphql
//   --operation-name <name>   pick one operation from a document with several
//   --out <file>       write the full response there instead of to stdout
//
// Exit codes: 0 ok, 1 invalid operation or nothing found, 2 GraphQL or HTTP error, 3 a destructive
// mutation was previewed and needs --confirm, 64 usage error or no server.
//
// Global: --url <graphql endpoint> (or ACCOUNTER_LOCAL_URL), default http://localhost:4000/graphql.
// Only a loopback host is accepted: deployed Accounter is reached through the MCP connector.
// The token comes from ACCOUNTER_LOCAL_TOKEN when set, otherwise from the token file
// (ACCOUNTER_LOCAL_TOKEN_FILE, default ~/.config/accounter/local-graphql-token.json).
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSchema, Kind, parse, print, validate, visit } from 'graphql';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const LOCAL_SCHEMA = join(REPO_ROOT, 'schema.graphql');
const TYPEDEFS_ROOT = join(REPO_ROOT, 'packages/server/src/modules');
const DEFAULT_URL = 'http://localhost:4000/graphql';
const AGENT_CLIENT = 'claude-code-local';
const TOKEN_FILE =
  process.env.ACCOUNTER_LOCAL_TOKEN_FILE ||
  join(
    process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
    'accounter',
    'local-graphql-token.json',
  );
// Above this many characters a response goes to a file, so one wide query cannot flood the context.
const INLINE_LIMIT = 30_000;

class UsageError extends Error {}

// ---------- arguments ----------

const FLAGS_WITH_VALUE = new Set([
  'url',
  'kind',
  'coordinate',
  'budget',
  'find',
  'doc',
  'vars',
  'vars-file',
  'confirm',
  'scope',
  'operation-name',
  'out',
]);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--') || arg === '-') {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    let value = true;
    if (FLAGS_WITH_VALUE.has(name)) {
      if (eq !== -1) value = arg.slice(eq + 1);
      else if (i + 1 < argv.length) value = argv[++i];
      else throw new UsageError(`--${name} needs a value`);
    } else if (eq !== -1) {
      throw new UsageError(`--${name} takes no value`);
    }
    if (name === 'coordinate') (flags.coordinate ??= []).push(value);
    else flags[name] = value;
  }
  return { positional, flags };
}

// ---------- endpoint ----------

function isLoopbackHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    /^127(\.\d{1,3}){3}$/.test(host)
  );
}

function endpoint(flags) {
  const raw = flags.url || process.env.ACCOUNTER_LOCAL_URL || DEFAULT_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new UsageError(`Not a URL: ${raw}`);
  }
  if (!isLoopbackHostname(url.hostname)) {
    throw new UsageError(
      `Refusing ${url.host}: this skill talks to a local server only. Use the Accounter MCP connector for a deployed Accounter.`,
    );
  }
  return url;
}

// ---------- token ----------

function decodeJwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!header || typeof header.alg !== 'string') return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detectKind(value) {
  if (decodeJwtPayload(value)) return 'jwt';
  if (UUID.test(value)) return 'dev';
  return 'api-key';
}

function normaliseToken(raw) {
  let value = String(raw).trim();
  // Copied from a request's headers: "authorization: Bearer eyJ…", "X-API-Key: …", "X-Dev-Auth: …".
  value = value.replace(/^(authorization|x-api-key|x-dev-auth)\s*:\s*/i, '');
  value = value.replace(/^(bearer|basic)\s+/i, '');
  return value.trim();
}

const KINDS = new Set(['jwt', 'api-key', 'dev']);

function loadToken() {
  if (process.env.ACCOUNTER_LOCAL_TOKEN) {
    const value = normaliseToken(process.env.ACCOUNTER_LOCAL_TOKEN);
    const kind = process.env.ACCOUNTER_LOCAL_TOKEN_KIND || detectKind(value);
    return { kind, value, source: 'ACCOUNTER_LOCAL_TOKEN' };
  }
  if (!existsSync(TOKEN_FILE)) return null;
  const stored = JSON.parse(readFileSync(TOKEN_FILE, 'utf8'));
  return { kind: stored.kind, value: stored.value, source: TOKEN_FILE };
}

function authHeaders(token) {
  if (!token) return {};
  if (token.kind === 'jwt') return { authorization: `Bearer ${token.value}` };
  if (token.kind === 'dev') return { 'x-dev-auth': token.value };
  return { 'x-api-key': token.value };
}

function describeToken(token) {
  const lines = [`kind: ${token.kind}`, `source: ${token.source}`];
  if (token.kind === 'jwt') {
    const payload = decodeJwtPayload(token.value) ?? {};
    if (payload.sub) lines.push(`subject: ${payload.sub}`);
    if (payload.exp) {
      const expires = new Date(payload.exp * 1000);
      const minutes = Math.round((expires.getTime() - Date.now()) / 60_000);
      lines.push(
        minutes > 0
          ? `expires: ${expires.toISOString()} (in ${minutes} min)`
          : `expired: ${expires.toISOString()} (${-minutes} min ago): copy a fresh one from the browser`,
      );
    }
  } else if (token.kind === 'dev') {
    lines.push(`user id: ${token.value}`, 'needs a server started with ALLOW_DEV_AUTH=1');
  } else {
    lines.push(`key: …${token.value.slice(-4)}`);
  }
  return lines.join('\n');
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function cmdToken(positional, flags) {
  const [action, value] = positional;
  if (action === 'set') {
    const raw = value ?? (await readStdin());
    const token = normaliseToken(raw);
    if (!token) throw new UsageError('No token given: pass it as an argument or on stdin.');
    const kind = flags.kind || detectKind(token);
    if (!KINDS.has(kind)) throw new UsageError(`--kind must be one of ${[...KINDS].join(', ')}`);
    mkdirSync(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
    writeFileSync(TOKEN_FILE, JSON.stringify({ kind, value: token }), { mode: 0o600 });
    chmodSync(TOKEN_FILE, 0o600);
    console.log(`Saved.\n${describeToken({ kind, value: token, source: TOKEN_FILE })}`);
    return 0;
  }
  if (action === 'show') {
    const token = loadToken();
    console.log(token ? describeToken(token) : `No token. Store one with: token set <token>`);
    return token ? 0 : 1;
  }
  if (action === 'clear') {
    rmSync(TOKEN_FILE, { force: true });
    console.log(`Removed ${TOKEN_FILE}`);
    return 0;
  }
  throw new UsageError('token set [--kind jwt|api-key|dev] [<token>] | token show | token clear');
}

// ---------- local schema ----------

function newestTypeDefMtime() {
  let newest = 0;
  for (const module of readdirSync(TYPEDEFS_ROOT)) {
    const dir = join(TYPEDEFS_ROOT, module, 'typeDefs');
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      if (file.endsWith('.graphql.ts'))
        newest = Math.max(newest, statSync(join(dir, file)).mtimeMs);
    }
  }
  return newest;
}

let schemaCache;
function localSchema() {
  if (schemaCache) return schemaCache;
  if (!existsSync(LOCAL_SCHEMA)) {
    throw new UsageError(`${LOCAL_SCHEMA} is missing: run \`yarn generate\` first.`);
  }
  if (newestTypeDefMtime() > statSync(LOCAL_SCHEMA).mtimeMs) {
    console.error(
      'warning: a typeDefs file is newer than schema.graphql. Run `yarn generate` so the local schema matches the code.',
    );
  }
  const sdl = readFileSync(LOCAL_SCHEMA, 'utf8');
  const document = parse(sdl, { noLocation: true });
  schemaCache = { document, schema: buildSchema(sdl, { assumeValidSDL: true }) };
  return schemaCache;
}

function namedTypeOf(typeNode) {
  let node = typeNode;
  while (node.kind !== Kind.NAMED_TYPE) node = node.type;
  return node.name.value;
}

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/** Names that contain the input or are a typo away from it, closest first. */
function similar(input, names) {
  const needle = input.toLowerCase();
  return names
    .map(name => {
      const lower = name.toLowerCase();
      return {
        name,
        score: Math.min(lower.includes(needle) ? 1 : Infinity, editDistance(needle, lower)),
      };
    })
    .filter(({ score }) => score <= Math.max(2, Math.floor(needle.length / 3)))
    .sort((a, b) => a.score - b.score || a.name.length - b.name.length)
    .slice(0, 15)
    .map(({ name }) => name);
}

const BUILT_IN = new Set(['String', 'Int', 'Float', 'Boolean', 'ID']);

function cmdSdl(positional, flags) {
  const { document } = localSchema();
  const definitions = new Map();
  for (const definition of document.definitions) {
    if (definition.name) definitions.set(definition.name.value, definition);
  }
  const out = [];

  if (flags.find) {
    const pattern = new RegExp(flags.find, 'i');
    for (const root of ['Query', 'Mutation']) {
      const fields = (definitions.get(root)?.fields ?? []).filter(
        field =>
          pattern.test(field.name.value) ||
          (flags['in-descriptions'] && pattern.test(field.description?.value ?? '')),
      );
      for (const field of fields) {
        const agent = field.directives?.find(d => d.name.value === 'agent');
        const args = (field.arguments ?? [])
          .map(a => `${a.name.value}: ${print(a.type)}`)
          .join(', ');
        const marker = root === 'Mutation' ? (agent ? ` ${print(agent)}` : ' (not @agent)') : '';
        out.push(`${root}.${field.name.value}(${args}): ${print(field.type)}${marker}`);
      }
    }
    const types = [...definitions.keys()].filter(
      name => name !== 'Query' && name !== 'Mutation' && pattern.test(name),
    );
    if (types.length) out.push('', `types: ${types.join(', ')}`);
    console.log(out.length ? out.join('\n') : `Nothing matches /${flags.find}/i.`);
    return 0;
  }

  if (!positional.length) throw new UsageError('sdl <Type | Type.field>... or sdl --find <regex>');
  let missing = 0;
  for (const coordinate of positional) {
    const [typeName, fieldName] = coordinate.split('.');
    const definition = definitions.get(typeName);
    if (!definition) {
      missing++;
      const near = similar(typeName, [...definitions.keys()]);
      out.push(`# ${typeName}: no such type.${near.length ? ` Similar: ${near.join(', ')}` : ''}`);
      continue;
    }
    if (!fieldName) {
      out.push(print(definition));
      continue;
    }
    const field = [...(definition.fields ?? []), ...(definition.values ?? [])].find(
      f => f.name.value === fieldName,
    );
    if (!field) {
      missing++;
      const near = similar(
        fieldName,
        [...(definition.fields ?? []), ...(definition.values ?? [])].map(f => f.name.value),
      );
      out.push(
        `# ${coordinate}: ${typeName} has no field ${fieldName}.${near.length ? ` Similar: ${near.join(', ')}` : ''}`,
      );
      continue;
    }
    out.push(`# ${coordinate}`, print(field));
    if (flags.expand) {
      const referenced = new Set();
      for (const arg of field.arguments ?? []) referenced.add(namedTypeOf(arg.type));
      if (field.type) referenced.add(namedTypeOf(field.type));
      for (const name of referenced) {
        if (!BUILT_IN.has(name) && definitions.has(name))
          out.push('', print(definitions.get(name)));
      }
    }
  }
  console.log(out.join('\n\n'));
  return missing ? 1 : 0;
}

// ---------- operations ----------

async function readOperation(positional, flags) {
  if (typeof flags.doc === 'string') return flags.doc;
  const source = positional[0];
  if (!source) throw new UsageError('Give the operation as a file, "-" for stdin, or --doc.');
  if (source === '-') return readStdin();
  return readFileSync(source, 'utf8');
}

function validateLocally(text) {
  const { schema } = localSchema();
  let document;
  try {
    document = parse(text);
  } catch (error) {
    return { document: null, errors: [error] };
  }
  return { document, errors: validate(schema, document) };
}

function reportValidation(errors) {
  for (const error of errors) {
    const where = error.locations?.map(l => `${l.line}:${l.column}`).join(', ');
    console.error(`invalid${where ? ` (${where})` : ''}: ${error.message}`);
  }
}

async function cmdValidate(positional, flags) {
  const { errors } = validateLocally(await readOperation(positional, flags));
  if (errors.length) {
    reportValidation(errors);
    return 1;
  }
  console.log('Valid against local schema.graphql.');
  return 0;
}

function withOperationDirective(document, directive, operationName) {
  let found = 0;
  const updated = visit(document, {
    OperationDefinition(node) {
      if (operationName && node.name?.value !== operationName) return undefined;
      if (node.operation !== 'mutation') return undefined;
      found++;
      if (node.directives?.some(d => d.name.value === directive)) return undefined;
      return {
        ...node,
        directives: [
          ...(node.directives ?? []),
          { kind: Kind.DIRECTIVE, name: { kind: Kind.NAME, value: directive }, arguments: [] },
        ],
      };
    },
  });
  if (!found)
    throw new UsageError(
      `--${directive === 'dryRun' ? 'dry-run' : directive} applies to a mutation only.`,
    );
  return updated;
}

function variablesFrom(flags) {
  const raw =
    typeof flags['vars-file'] === 'string'
      ? readFileSync(flags['vars-file'], 'utf8')
      : typeof flags.vars === 'string'
        ? flags.vars
        : null;
  if (raw === null) return {};
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new UsageError(`Variables are not JSON: ${error.message}`);
  }
}

function emit(body, flags) {
  const text = JSON.stringify(body, null, 2);
  if (typeof flags.out === 'string') {
    writeFileSync(flags.out, text);
    console.log(`Response (${text.length} chars) written to ${flags.out}`);
    return;
  }
  if (text.length <= INLINE_LIMIT) {
    console.log(text);
    return;
  }
  const file = join(tmpdir(), `accounter-gql-${Date.now()}.json`);
  writeFileSync(file, text);
  console.log(
    `Response is ${text.length} chars; written to ${file}. Read parts of it (e.g. with jq), or select fewer fields.\n` +
      `${text.slice(0, 2000)}\n…`,
  );
}

async function post(url, headers, body) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new UsageError(
      `No answer from ${url.origin} (${error.cause?.code ?? error.message}). Is the server running? Start it with \`yarn workspace @accounter/server dev\`.`,
    );
  }
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: { httpStatus: response.status, text } };
  }
}

function buildHeaders(flags, token) {
  const headers = { ...authHeaders(token) };
  if (!flags['no-agent']) headers['x-agent-client'] = AGENT_CLIENT;
  if (typeof flags.confirm === 'string') headers['x-agent-confirm'] = flags.confirm;
  if (typeof flags.scope === 'string') headers['x-business-scope'] = flags.scope;
  return headers;
}

function explainFailure(body, token) {
  const messages = (body.errors ?? [])
    .map(e => `${e.extensions?.code ?? ''} ${e.message}`)
    .join('\n');
  const hints = [];
  if (/UNAUTHENTICATED|not authenticated|authentication required/i.test(messages)) {
    if (!token) hints.push('No token is stored: ask the user for one and run `token set`.');
    else if (token.kind === 'jwt') {
      const exp = decodeJwtPayload(token.value)?.exp;
      if (exp && exp * 1000 < Date.now())
        hints.push('The JWT has expired: ask the user for a fresh one.');
      else
        hints.push(
          'The server did not accept the JWT: check AUTH0_DOMAIN/AUTH0_AUDIENCE of the local server match the app the token came from.',
        );
    } else if (token.kind === 'dev') {
      hints.push(
        'A dev-auth user id works only when the server was started with ALLOW_DEV_AUTH=1, and the id must be a business_users.user_id.',
      );
    } else {
      hints.push('The API key was not accepted: it may be revoked, or belong to another database.');
    }
  }
  if (/AGENT_FORBIDDEN|not available to agents/.test(messages)) {
    hints.push(
      "Agent mode refuses this field. With the user's OK, repeat with --no-agent (see SKILL.md).",
    );
  }
  const confirmation = body.extensions?.confirmation;
  if (confirmation?.token) {
    hints.push(
      `Destructive: nothing was applied. Show the user the preview; to apply, send the same operation and variables with --confirm ${confirmation.token} (expires ${confirmation.expiresAt}).`,
    );
  }
  for (const hint of hints) console.error(`hint: ${hint}`);
}

async function cmdRun(positional, flags) {
  endpoint(flags);
  const text = await readOperation(positional, flags);
  let document;
  if (flags['no-validate']) {
    document = parse(text);
  } else {
    const result = validateLocally(text);
    if (result.errors.length) {
      reportValidation(result.errors);
      console.error(
        'Not sent. Fix the operation (look fields up with `sdl`), or pass --no-validate if the running server is ahead of schema.graphql.',
      );
      return 1;
    }
    document = result.document;
  }
  const operationName =
    typeof flags['operation-name'] === 'string' ? flags['operation-name'] : undefined;
  if (flags['dry-run']) document = withOperationDirective(document, 'dryRun', operationName);
  if (flags.atomic) document = withOperationDirective(document, 'atomic', operationName);

  const url = endpoint(flags);
  const token = loadToken();
  if (!token) console.error('warning: no token stored; sending the request unauthenticated.');
  const { status, body } = await post(url, buildHeaders(flags, token), {
    query: print(document),
    variables: variablesFrom(flags),
    ...(operationName ? { operationName } : {}),
  });
  emit(body, flags);
  const transaction = body.extensions?.transaction;
  if (transaction) {
    console.error(
      `transaction: ${transaction.mode}, ${transaction.committed ? 'committed' : 'rolled back (nothing saved)'}${transaction.failed?.length ? `; failed: ${transaction.failed.join(', ')}` : ''}`,
    );
  }
  if (body.errors?.length || status >= 400) {
    explainFailure(body, token);
    // 3: a destructive mutation was previewed, not applied; 2: any other error.
    return body.extensions?.confirmation?.token ? 3 : 2;
  }
  return 0;
}

async function cmdWhoami(flags) {
  const token = loadToken();
  if (!token) {
    console.error('No token stored. Ask the user for one and run `token set`.');
    return 1;
  }
  console.log(describeToken(token));
  const url = endpoint(flags);
  // No X-Business-Scope: myMemberships lists every business only without it.
  const { body } = await post(url, authHeaders(token), {
    query:
      '{ viewer { email status isSuperAdmin } myMemberships { businessId roleId businessName } }',
  });
  emit(body, flags);
  if (body.errors?.length) {
    explainFailure(body, token);
    return 2;
  }
  return 0;
}

async function cmdSearch(positional, flags) {
  const url = endpoint(flags);
  const searchUrl = new URL(url);
  searchUrl.pathname = `${url.pathname.replace(/\/$/, '')}/schema`;
  for (const intent of positional) searchUrl.searchParams.append('q', intent);
  for (const coordinate of flags.coordinate ?? [])
    searchUrl.searchParams.append('coordinate', coordinate);
  if (typeof flags.budget === 'string') searchUrl.searchParams.set('budget', flags.budget);
  if (!positional.length && !flags.coordinate) {
    throw new UsageError('search <intent>... [--coordinate Type.field]...');
  }
  let response;
  try {
    // Takes no credentials: the schema is as public here as through introspection.
    response = await fetch(searchUrl, { headers: { accept: 'application/json' } });
  } catch (error) {
    throw new UsageError(
      `No answer from ${url.origin} (${error.cause?.code ?? error.message}). Start the server (\`yarn workspace @accounter/server dev\`), or look the schema up offline with \`sdl\`.`,
    );
  }
  if (response.status === 204) {
    console.log('Nothing matched. Rephrase the intent, or try `sdl --find <regex>`.');
    return 1;
  }
  const text = await response.text();
  if (!response.ok) {
    console.error(`HTTP ${response.status}: ${text}`);
    return 2;
  }
  const result = JSON.parse(text);
  const out = [];
  for (const op of result.operations ?? []) {
    out.push(
      `# operation ${op.name} (${op.kind}) ${op.variables ?? ''}\n# ${op.description}\n${op.document}`,
    );
  }
  for (const op of result.related ?? []) {
    out.push(`# related: ${op.name} (${op.kind}) ${op.variables ?? ''}: ${op.summary}`);
  }
  for (const note of result.notes ?? []) out.push(`# note: ${note.title}\n${note.body}`);
  if (result.sdl)
    out.push(`# schema${result.detail ? ` (detail: ${result.detail})` : ''}\n${result.sdl}`);
  if (result.omitted?.length)
    out.push(`# also matched (look up with --coordinate): ${result.omitted.join(', ')}`);
  if (result.unknown?.length) out.push(`# unknown coordinates: ${result.unknown.join(', ')}`);
  console.log(out.join('\n\n'));
  return 0;
}

// ---------- main ----------

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, flags } = parseArgs(rest);
  switch (command) {
    case 'token':
      return cmdToken(positional, flags);
    case 'whoami':
      return cmdWhoami(flags);
    case 'search':
      return cmdSearch(positional, flags);
    case 'sdl':
      return cmdSdl(positional, flags);
    case 'validate':
      return cmdValidate(positional, flags);
    case 'run':
      return cmdRun(positional, flags);
    default:
      throw new UsageError(
        'Commands: token, whoami, search, sdl, validate, run. See the header of this file for options.',
      );
  }
}

main().then(
  code => process.exit(code ?? 0),
  error => {
    console.error(error instanceof UsageError ? error.message : error.stack || String(error));
    process.exit(error instanceof UsageError ? 64 : 1);
  },
);
