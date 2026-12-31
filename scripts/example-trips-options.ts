/**
 * Arguments and requests of `yarn example:trips` (`scripts/example-trips.ts`), kept apart from the
 * script and free of side effects so the unit test can exercise them.
 */
import { parseArgs } from 'node:util';
import type { SendOperation } from '../packages/server/src/demo-fixtures/example-trips/add-example-trips.js';

export const EXAMPLE_TRIPS_COMMAND = 'yarn example:trips';
export const TOKEN_VARIABLE = 'ACCOUNTER_TOKEN';
export const DEFAULT_URL = 'http://localhost:4000/graphql';

export const USAGE = `Usage: ${EXAMPLE_TRIPS_COMMAND} --business <id> [--url <GraphQL address>]
       [--dev-user <user id>] [--without-receipts]

Fills an EMPTY business with made-up business trips and employee expenses, to try the screens on:
five trips, each with one thing that makes the tax of a trip abroad hard to get right, and
expenses of the office waiting, sent back, approved and paid. It goes through the API as an owner
of the business, so it works on any Accounter, and refuses a business that has anything in its
books.

Options:
  --business <id>     The business to fill.
  --url <address>     The API (default: ${DEFAULT_URL}).
  --dev-user <id>     Act as this owner on a local server that runs with ALLOW_DEV_AUTH=1.
  --without-receipts  Attach no files, for a server that has no file storage.
  -h, --help          Show this help.

Without --dev-user, ${TOKEN_VARIABLE} holds an access token of an owner that may change data. Make
one for this business alone on your account page, and revoke it when you are done.`;

export type ExampleTripsArgs = {
  help: boolean;
  business: string;
  url: string;
  devUser: string | null;
  withReceipts: boolean;
};

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Parse the script's own arguments (`process.argv.slice(2)`). Throws on anything unknown. */
export function parseExampleTripsArgs(argv: readonly string[]): ExampleTripsArgs {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      business: { type: 'string' },
      url: { type: 'string' },
      'dev-user': { type: 'string' },
      'without-receipts': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });
  const args: ExampleTripsArgs = {
    help: values.help ?? false,
    business: values.business?.trim() ?? '',
    url: values.url?.trim() || DEFAULT_URL,
    devUser: values['dev-user']?.trim() || null,
    withReceipts: !values['without-receipts'],
  };
  if (args.help) {
    return args;
  }
  if (!UUID.test(args.business)) {
    throw new Error('--business must be the id of a business.');
  }
  if (args.devUser !== null && !UUID.test(args.devUser)) {
    throw new Error('--dev-user must be the id of a user.');
  }
  const { protocol, hostname } = new URL(args.url);
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  // a token, and dev auth, only go where nobody on the way can read them
  if (!isLocal && (protocol !== 'https:' || args.devUser)) {
    throw new Error(
      args.devUser
        ? '--dev-user only works on a local server.'
        : '--url must start with https:// unless the server is local.',
    );
  }
  return args;
}

/** Who the requests come from: an access token, or a user of a local server with dev auth. */
export function credentials(
  { devUser, business }: Pick<ExampleTripsArgs, 'devUser' | 'business'>,
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  const scope = { 'x-business-scope': business };
  if (devUser) {
    return { ...scope, 'x-dev-auth': devUser };
  }
  const token = env[TOKEN_VARIABLE]?.trim();
  if (!token) {
    throw new Error(`Set ${TOKEN_VARIABLE} to an access token of an owner of the business.`);
  }
  return { ...scope, authorization: `Bearer ${token}` };
}

/**
 * The body of a GraphQL request. Files go beside the operation, as the specification of multipart
 * requests has it (https://github.com/jaydenseric/graphql-multipart-request-spec).
 */
export function requestBody(
  query: string,
  variables: Record<string, unknown>,
): { body: string | FormData; headers: Record<string, string> } {
  const files = Object.entries(variables).filter(([, value]) => value instanceof File);
  if (files.length === 0) {
    return {
      body: JSON.stringify({ query, variables }),
      headers: { 'content-type': 'application/json' },
    };
  }
  const body = new FormData();
  const withoutFiles = { ...variables, ...Object.fromEntries(files.map(([name]) => [name, null])) };
  body.append('operations', JSON.stringify({ query, variables: withoutFiles }));
  body.append(
    'map',
    JSON.stringify(Object.fromEntries(files.map(([name]) => [name, [`variables.${name}`]]))),
  );
  for (const [name, file] of files) {
    body.append(name, file as File);
  }
  return { body, headers: {} };
}

/** Sends operations to a server, and throws what it answers when it refuses one. */
export function httpSender(url: string, headers: Record<string, string>): SendOperation {
  return async <T>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
    const request = requestBody(query, variables);
    const response = await fetch(url, {
      method: 'POST',
      headers: { ...headers, ...request.headers },
      body: request.body,
    });
    const answer = (await response.json().catch(() => null)) as {
      data?: T | null;
      errors?: Array<{ message: string }>;
    } | null;
    if (answer?.errors?.length) {
      throw new Error(answer.errors.map(({ message }) => message).join('\n'));
    }
    if (!answer?.data) {
      throw new Error(`The server answered with status ${response.status} and no data.`);
    }
    return answer.data;
  };
}
