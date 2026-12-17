import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as parseJs } from 'acorn';
import { buildSchema, parse as parseGraphql, validate } from 'graphql';
import { describe, expect, it, vi } from 'vitest';

/**
 * The plug-ins run inside NetSuite as SuiteScript 2.0 AMD modules. These tests load them with a
 * stand-in `define` and stand-ins for the N/ modules NetSuite provides.
 */

const SCRIPTS_DIR = new URL('../src/FileCabinet/SuiteScripts/accounter/', import.meta.url);
const LIB = 'accounter_bank_feed_lib.js';
const CONNECTIVITY = 'accounter_bank_feed_connectivity.js';
const PARSER = 'accounter_bank_feed_parser.js';
const SCHEMA_PATH = fileURLToPath(new URL('../../../schema.graphql', import.meta.url));

const source = (file: string) => readFileSync(new URL(file, SCRIPTS_DIR), 'utf8');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Module = any;

function loadModule(file: string, modules: Record<string, unknown>): Module {
  let result: Module;
  const define = (dependencies: string[], factory: (...args: unknown[]) => Module) => {
    result = factory(
      ...dependencies.map(name => {
        if (!(name in modules)) {
          throw new Error(`${file} needs ${name}, which the test does not provide`);
        }
        return modules[name];
      }),
    );
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('define', source(file))(define);
  return result;
}

function fakeHttps(responses: Array<{ code: number; body: unknown }>) {
  const post = vi.fn(() => {
    const next = responses.shift();
    if (!next) {
      throw new Error('no response left');
    }
    return {
      code: next.code,
      body: typeof next.body === 'string' ? next.body : JSON.stringify(next.body),
    };
  });
  const createSecureString = vi.fn(({ input }: { input: string }) => ({ secure: input }));
  return { post, createSecureString };
}

function loadAll(responses: Array<{ code: number; body: unknown }> = []) {
  const https = fakeHttps(responses);
  const log = { error: vi.fn(), debug: vi.fn() };
  const lib = loadModule(LIB, { 'N/https': https });
  const connectivity = loadModule(CONNECTIVITY, {
    'N/log': log,
    './accounter_bank_feed_lib': lib,
  });
  const parser = loadModule(PARSER, { './accounter_bank_feed_lib': lib });
  return { https, log, lib, connectivity, parser };
}

const account = {
  accountMappingKey: '410915-ILS',
  displayName: 'Main 608-410915 ILS',
  accountType: 'BANK',
  currency: 'ILS',
  groupName: 'Bank Hapoalim',
  lastUpdated: '2026-12-16T05:00:00',
};

const statement = {
  accountMappingKey: '410915-ILS',
  currency: 'ILS',
  failureReason: null,
  closingBalance: 1500.25,
  dataAsOfDate: '2026-12-16',
  transactions: [
    {
      id: 't-1',
      date: '2026-12-01',
      amount: -120.5,
      transactionTypeCode: 'DEBIT',
      payee: 'Acme <Ltd>',
      memo: 'Transfer',
      reference: null,
    },
  ],
};

const failedStatement = {
  accountMappingKey: 'gone-USD',
  currency: null,
  failureReason: 'Unknown account',
  closingBalance: null,
  dataAsOfDate: null,
  transactions: [],
};

const accountRequests = [
  {
    accountMappingKey: '410915-ILS',
    dataStartTime: '2026-10-17T02:30:11',
    dataEndTime: '2026-12-16T02:30:11',
  },
  { accountMappingKey: 'gone-USD', dataStartTime: '2026-10-17T02:30:11', dataEndTime: '2026-12-16T02:30:11' },
];

describe('the plug-in files', () => {
  it.each([LIB, CONNECTIVITY, PARSER])('%s is ES5, as SuiteScript 2.0 requires', file => {
    expect(() => parseJs(source(file), { ecmaVersion: 5 })).not.toThrow();
  });

  it.each([CONNECTIVITY, PARSER])('%s declares SuiteScript 2.x and its plug-in type', file => {
    expect(source(file)).toContain('@NApiVersion 2.x');
    expect(source(file)).toMatch(/@NScriptType (fiConnectivityPlugin|fiParserPlugin)/);
  });
});

describe.skipIf(!existsSync(SCHEMA_PATH))('the GraphQL the plug-in sends', () => {
  it('is valid against the Accounter schema', () => {
    const schema = buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), { assumeValid: true });
    const queries = [...source(LIB).matchAll(/var \w+_QUERY =\s*([\s\S]*?);\n/g)].map(match =>
      // the queries are string literals joined with +
      [...match[1].matchAll(/'([^']*)'/g)].map(part => part[1]).join(''),
    );
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(validate(schema, parseGraphql(query))).toEqual([]);
    }
  });
});

describe('accounter_bank_feed_lib', () => {
  it('sends the API key from the API secret, never in clear', () => {
    const { lib, https } = loadAll([{ code: 200, body: { data: { netSuiteBankFeedAccounts: [] } } }]);
    lib.fetchAccounts();
    expect(https.createSecureString).toHaveBeenCalledWith({
      input: '{custsecret_accounter_bank_feed_key}',
    });
    const [[request]] = https.post.mock.calls as unknown as [[{ url: string; headers: object }]];
    expect(request.url).toBe(lib.ACCOUNTER_GRAPHQL_URL);
    expect(request.headers).toMatchObject({
      'X-API-Key': { secure: '{custsecret_accounter_bank_feed_key}' },
    });
  });

  it('asks Accounter for dates, without NetSuite times', () => {
    const { lib } = loadAll();
    expect(lib.toStatementRequests(accountRequests)).toEqual([
      { accountMappingKey: '410915-ILS', fromDate: '2026-10-17', toDate: '2026-12-16' },
      { accountMappingKey: 'gone-USD', fromDate: '2026-10-17', toDate: '2026-12-16' },
    ]);
  });

  it('throws GraphQL errors and bad answers with what Accounter said', () => {
    const { lib } = loadAll([
      { code: 200, body: { errors: [{ message: 'Unauthorized' }] } },
      { code: 502, body: 'Bad Gateway' },
      { code: 500, body: {} },
    ]);
    expect(() => lib.fetchAccounts()).toThrow('Accounter refused the request: Unauthorized');
    expect(() => lib.fetchAccounts()).toThrow('status 502 with a body that is not JSON');
    expect(() => lib.fetchAccounts()).toThrow('Accounter answered status 500');
  });

  it('adds the failure reasons Accounter gave to NetSuite account requests', () => {
    const { lib } = loadAll();
    expect(lib.withFailureReasons(accountRequests, [statement, failedStatement])).toEqual([
      accountRequests[0],
      { ...accountRequests[1], failureReason: 'Unknown account' },
    ]);
  });

  it('leaves out empty values and text that looks like HTML', () => {
    const { lib } = loadAll();
    expect(lib.toNewTransaction(statement, statement.transactions[0])).toEqual({
      date: '2026-12-01',
      amount: -120.5,
      transactionTypeCode: 'DEBIT',
      uniqueId: 't-1',
      payee: 'Acme  Ltd',
      currency: 'ILS',
      memo: 'Transfer',
    });
    expect(lib.toAccountData(failedStatement)).toEqual({ accountId: 'gone-USD' });
  });
});

describe('the connectivity plug-in', () => {
  it('lists Accounter accounts for linking', () => {
    const { connectivity } = loadAll([
      { code: 200, body: { data: { netSuiteBankFeedAccounts: [account] } } },
    ]);
    const context = { addAccount: vi.fn() };
    connectivity.getAccounts(context);
    expect(context.addAccount).toHaveBeenCalledWith(account);
  });

  it('downloads the requested statements and reports failures per account', () => {
    const { connectivity } = loadAll([
      {
        code: 200,
        body: { data: { netSuiteBankFeedTransactions: [statement, failedStatement] } },
      },
    ]);
    const context = {
      accountRequestsJSON: JSON.stringify(accountRequests),
      addDataChunk: vi.fn(),
      returnAccountRequestsJSON: vi.fn(),
    };
    connectivity.getTransactionData(context);
    expect(JSON.parse(context.addDataChunk.mock.calls[0][0].dataChunk)).toEqual({
      statements: [statement, failedStatement],
    });
    expect(JSON.parse(context.returnAccountRequestsJSON.mock.calls[0][0].accountsJson)).toEqual([
      accountRequests[0],
      { ...accountRequests[1], failureReason: 'Unknown account' },
    ]);
  });

  it('retries later when Accounter cannot be reached and NetSuite allows it', () => {
    const { connectivity, log } = loadAll([{ code: 503, body: 'down' }]);
    const context = {
      addAccount: vi.fn(),
      isRetryAllowed: () => true,
      retry: vi.fn(),
    };
    connectivity.getAccounts(context);
    expect(context.retry).toHaveBeenCalledWith({
      deltaMinutesLater: 30,
      currentFailureReason: expect.stringContaining('status 503'),
    });
    expect(log.error).toHaveBeenCalled();
    expect(context.addAccount).not.toHaveBeenCalled();
  });

  it('fails the import when no retry is left', () => {
    const { connectivity } = loadAll([{ code: 503, body: 'down' }]);
    const context = {
      accountRequestsJSON: JSON.stringify(accountRequests),
      addDataChunk: vi.fn(),
      returnAccountRequestsJSON: vi.fn(),
      isRetryAllowed: () => false,
      retry: vi.fn(),
    };
    expect(() => connectivity.getTransactionData(context)).toThrow('status 503');
    expect(context.addDataChunk).not.toHaveBeenCalled();
  });
});

describe('the parser plug-in', () => {
  it('turns the download into account and transaction data, skipping failed accounts', () => {
    const { parser } = loadAll();
    const accountData = { createNewTransaction: vi.fn() };
    const context = {
      inputData: { getContents: () => JSON.stringify({ statements: [statement, failedStatement] }) },
      createAccountData: vi.fn(() => accountData),
    };
    parser.parseData(context);
    expect(context.createAccountData).toHaveBeenCalledTimes(1);
    expect(context.createAccountData).toHaveBeenCalledWith({
      accountId: '410915-ILS',
      dataAsOfDate: '2026-12-16',
      closingBalance: 1500.25,
    });
    expect(accountData.createNewTransaction).toHaveBeenCalledTimes(1);
    expect(accountData.createNewTransaction.mock.calls[0][0]).toMatchObject({
      uniqueId: 't-1',
      amount: -120.5,
      transactionTypeCode: 'DEBIT',
    });
  });

  it('maps every code Accounter sends to a NetSuite bank data type', () => {
    const { parser } = loadAll();
    const context = { createNewStandardTransactionCode: vi.fn() };
    parser.getStandardTransactionCodes(context);
    expect(context.createNewStandardTransactionCode.mock.calls.map(call => call[0])).toEqual([
      { transactionCode: 'CREDIT', transactionType: 'CREDIT' },
      { transactionCode: 'DEBIT', transactionType: 'DEBIT' },
      { transactionCode: 'FEE', transactionType: 'FEE' },
    ]);
  });
});
