import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  credentials,
  DEFAULT_URL,
  httpSender,
  parseExampleTripsArgs,
  requestBody,
  TOKEN_VARIABLE,
} from '../example-trips-options.js';

/**
 * `yarn example:trips` writes to whatever Accounter it is pointed at, as an owner. These pin where
 * it sends that owner's token. The examples themselves are tested end to end in
 * `packages/server/src/__tests__/example-trips.integration.test.ts`. Nothing here leaves the
 * machine: `fetch` is stubbed, and the spawned script stops before it sends anything.
 */

const BUSINESS = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';
const REMOTE = 'https://accounter.invalid/graphql';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseExampleTripsArgs', () => {
  it('fills a business of the local server, with receipts, unless told otherwise', () => {
    expect(parseExampleTripsArgs(['--business', ` ${BUSINESS} `])).toEqual({
      help: false,
      business: BUSINESS,
      url: DEFAULT_URL,
      devUser: null,
      withReceipts: true,
    });
    expect(
      parseExampleTripsArgs(['--business', BUSINESS, '--url', REMOTE, '--without-receipts']),
    ).toMatchObject({ url: REMOTE, withReceipts: false });
  });

  it('asks for nothing else when help is wanted', () => {
    expect(parseExampleTripsArgs(['-h'])).toMatchObject({ help: true });
  });

  it.each([
    [[], '--business must be the id of a business.'],
    [['--business', 'Example Ltd'], '--business must be the id of a business.'],
    [['--business', BUSINESS, '--dev-user', 'me'], '--dev-user must be the id of a user.'],
    [
      ['--business', BUSINESS, '--url', 'http://accounter.invalid/graphql'],
      '--url must start with https:// unless the server is local.',
    ],
    [
      ['--business', BUSINESS, '--url', REMOTE, '--dev-user', USER],
      '--dev-user only works on a local server.',
    ],
  ])('refuses %j', (argv, message) => {
    expect(() => parseExampleTripsArgs(argv)).toThrow(message);
  });

  it('refuses an option it does not know', () => {
    expect(() => parseExampleTripsArgs(['--business', BUSINESS, '--force'])).toThrow(/--force/);
  });
});

describe('credentials', () => {
  it('are the token of an owner, for the one business', () => {
    expect(
      credentials({ business: BUSINESS, devUser: null }, { [TOKEN_VARIABLE]: ' example-token ' }),
    ).toEqual({ 'x-business-scope': BUSINESS, authorization: 'Bearer example-token' });
    expect(() => credentials({ business: BUSINESS, devUser: null }, {})).toThrow(TOKEN_VARIABLE);
  });

  it('are the user of a local server, and then the token stays home', () => {
    expect(
      credentials({ business: BUSINESS, devUser: USER }, { [TOKEN_VARIABLE]: 'example-token' }),
    ).toEqual({ 'x-business-scope': BUSINESS, 'x-dev-auth': USER });
  });
});

describe('requestBody', () => {
  it('sends files beside the operation, each in the place of its variable', () => {
    const receipt = new File(['a receipt'], 'receipt.pdf', { type: 'application/pdf' });
    const { body, headers } = requestBody('mutation', { input: { id: 1 }, receipt });
    expect(headers).toEqual({});
    const form = body as FormData;
    expect(JSON.parse(form.get('operations') as string)).toEqual({
      query: 'mutation',
      variables: { input: { id: 1 }, receipt: null },
    });
    expect(JSON.parse(form.get('map') as string)).toEqual({ receipt: ['variables.receipt'] });
    expect((form.get('receipt') as File).name).toBe('receipt.pdf');
  });

  it('is plain JSON when there are none', () => {
    expect(requestBody('query', { id: 1 })).toEqual({
      body: '{"query":"query","variables":{"id":1}}',
      headers: { 'content-type': 'application/json' },
    });
  });
});

describe('httpSender', () => {
  const answer = (body: unknown, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  const send = httpSender(REMOTE, { authorization: 'Bearer example-token' });

  it('gives the data of an answer', async () => {
    answer({ data: { ok: true } });
    await expect(send('query')).resolves.toEqual({ ok: true });
  });

  it('throws what the server says when it refuses', async () => {
    answer({ data: null, errors: [{ message: 'Not allowed' }] });
    await expect(send('query')).rejects.toThrow('Not allowed');
    answer('Bad gateway', 502);
    await expect(send('query')).rejects.toThrow('status 502');
  });
});

describe('yarn example:trips', () => {
  const run = (args: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', join(import.meta.dirname, '../example-trips.ts'), ...args],
      { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } },
    );

  it('explains itself, and stops before it sends anything without a token', () => {
    expect(run(['--help'])).toMatchObject({ status: 0, stdout: expect.stringContaining('Usage:') });
    const refused = run(['--business', BUSINESS]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain(TOKEN_VARIABLE);
  }, 30_000);
});
