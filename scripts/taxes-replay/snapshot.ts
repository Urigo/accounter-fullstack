import { buildClientSchema, getIntrospectionQuery, type GraphQLSchema } from 'graphql';
import { REPLAY_USER_ID } from '../ledger-replay/database.js';
import { GRAPHQL_URL, type ReplayServer } from '../ledger-replay/server.js';
import { fitQuery } from './fit-query.js';
import { periodLabel, type ReportDefinition, type ReportVariables } from './reports.js';
import type { ReportOutcome } from './types.js';

/**
 * Runs one side of the replay: every report of every business and period is asked of the server
 * under test through the GraphQL API, as the app asks for it. Only queries are sent.
 */

const PARALLEL = 4;

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: { message: string; path?: (string | number)[] }[];
};

class ServerDown extends Error {}

async function post(
  server: ReplayServer,
  ownerId: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<GraphQLResponse> {
  let response: Response;
  try {
    response = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-dev-auth': REPLAY_USER_ID,
        'x-business-scope': ownerId,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new ServerDown();
  }
  if (response.status >= 500 && !server.isUp()) {
    throw new ServerDown();
  }
  return (await response.json()) as GraphQLResponse;
}

/** The API of the server under test, to fit each query to. */
export async function readSchema(server: ReplayServer, ownerId: string): Promise<GraphQLSchema> {
  const response = await post(server, ownerId, getIntrospectionQuery(), {});
  if (!response.data) {
    throw new Error(
      `The server did not describe its API: ${response.errors?.[0]?.message ?? 'no data'}`,
    );
  }
  return buildClientSchema(response.data as never);
}

const lines = (text: string) => {
  const all = text.split(/\r?\n/);
  while (all.length && all.at(-1) === '') {
    all.pop();
  }
  return all;
};

/**
 * Turns the fields that hold a whole file into its lines, so the comparison shows the lines that
 * differ. `paths` are field names from the root of the response; lists on the way are entered.
 */
export function splitTextFields(
  data: unknown,
  paths: string[],
  decode: (value: string) => string = value => value,
): unknown {
  let shaped = data;
  for (const path of paths) {
    const walk = (value: unknown, names: string[]): unknown => {
      if (value === null || value === undefined) {
        return value;
      }
      if (Array.isArray(value)) {
        return value.map(item => walk(item, names));
      }
      if (names.length === 0) {
        return typeof value === 'string' ? lines(decode(value)) : value;
      }
      if (typeof value !== 'object') {
        return value;
      }
      const [name, ...rest] = names;
      const record = value as Record<string, unknown>;
      return name in record ? { ...record, [name]: walk(record[name], rest) } : record;
    };
    shaped = walk(shaped, path.split('.'));
  }
  return shaped;
}

const fromBase64 = (value: string) => Buffer.from(value, 'base64').toString('latin1');

/** One report of one business and period, as this version of the server answers it. */
async function readReport(
  server: ReplayServer,
  schema: GraphQLSchema,
  definition: ReportDefinition,
  period: ReportVariables,
): Promise<Pick<ReportOutcome, 'status' | 'message' | 'data' | 'skippedFields'>> {
  const fitted = fitQuery(schema, definition.query, definition.variables(period));
  if (!fitted.available) {
    return {
      status: fitted.missing ? 'unavailable' : 'error',
      message: fitted.reason,
      data: null,
      skippedFields: [],
    };
  }
  let response: GraphQLResponse | null = null;
  for (let tries = 0; tries < 2 && !response; tries += 1) {
    try {
      await server.ensureUp();
      response = await post(server, period.ownerId, fitted.query, fitted.variables);
    } catch (error) {
      if (!(error instanceof ServerDown)) {
        return {
          status: 'error',
          message: (error as Error).message,
          data: null,
          skippedFields: fitted.skipped,
        };
      }
    }
  }
  if (!response) {
    return {
      status: 'error',
      message: 'the server died on this report, twice',
      data: null,
      skippedFields: fitted.skipped,
    };
  }
  const errors = (response.errors ?? []).map(error =>
    error.path?.length ? `${error.path.join('.')}: ${error.message}` : error.message,
  );
  const data = response.data ?? null;
  const answered = data !== null && Object.values(data).some(value => value !== null);
  if (errors.length && !answered) {
    return {
      status: 'error',
      message: errors.join('; '),
      data: null,
      skippedFields: fitted.skipped,
    };
  }
  let shaped = definition.prepare ? definition.prepare(data) : data;
  shaped = splitTextFields(shaped, definition.textFields ?? []);
  shaped = splitTextFields(shaped, definition.base64TextFields ?? [], fromBase64);
  // A report that came back with part of it failing is compared as it is, errors included.
  return {
    status: 'ok',
    message: null,
    data: errors.length ? { ...(shaped as object), errors } : shaped,
    skippedFields: fitted.skipped,
  };
}

export type ReportRequest = { definition: ReportDefinition; period: ReportVariables };

export async function snapshotSide(params: {
  server: ReplayServer;
  requests: ReportRequest[];
  onProgress?: (done: number, total: number) => void;
}): Promise<ReportOutcome[]> {
  const { server, requests, onProgress } = params;
  const schemas = new Map<string, GraphQLSchema>();
  const outcomes: ReportOutcome[] = Array.from({ length: requests.length });
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < requests.length) {
      const index = next;
      next += 1;
      const { definition, period } = requests[index];
      const started = Date.now();
      let result: Awaited<ReturnType<typeof readReport>>;
      try {
        let schema = schemas.get(period.ownerId);
        if (!schema) {
          await server.ensureUp();
          schema = await readSchema(server, period.ownerId);
          schemas.set(period.ownerId, schema);
        }
        result = await readReport(server, schema, definition, period);
      } catch (error) {
        const message = error instanceof ServerDown ? 'the server died' : (error as Error).message;
        result = { status: 'error', message, data: null, skippedFields: [] };
      }
      outcomes[index] = {
        ownerId: period.ownerId,
        report: definition.key,
        period: periodLabel(
          period.year,
          definition.frequency === 'monthly' ? period.month : undefined,
        ),
        ...result,
        milliseconds: Date.now() - started,
      };
      done += 1;
      onProgress?.(done, requests.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return outcomes;
}
