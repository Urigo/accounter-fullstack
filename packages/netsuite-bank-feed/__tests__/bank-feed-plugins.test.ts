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
  const lib = loadModule(LIB, { 'N/https': https, 'N/runtime': { accountId: '1234567_SB1' } });
  const connectivity = loadModule(CONNECTIVITY, {
    'N/error': { create: (options: object) => options },
    'N/log': log,
    './accounter_bank_feed_lib': lib,
  });
  const parser = loadModule(PARSER, { './accounter_bank_feed_lib': lib });
  return { https, log, lib, connectivity, parser };
}

const account = {
  accountMappingKey: '123456-ILS',
  displayName: 'Main 100-123456 ILS',
  accountType: 'BANK',
  currency: 'ILS',
  groupName: 'Bank Hapoalim',
  lastUpdated: '2026-12-16T05:00:00',
};

const statement = {
  accountMappingKey: '123456-ILS',
  currency: 'ILS',
  failureReason: null,
  closingBalance: 1500.25,
  dataAsOfDate: '2026-12-16',
  continueFrom: null,
  transactions: [
    {
      id: 't-1',
      date: '2026-12-01',
      amount: -120.5,
      transactionTypeCode: 'DEBIT',
      payee: 'Acme <Ltd>',
      memo: 'Transfer',
      reference: null,
      customerName: null,
      customerId: null,
      invoiceNumbers: [],
    },
  ],
};

const failedStatement = {
  accountMappingKey: 'gone-USD',
  currency: null,
  failureReason: 'Unknown account',
  closingBalance: null,
  dataAsOfDate: null,
  continueFrom: null,
  transactions: [],
};

/** A downloaded file as NetSuite hands it to the parser */
const fileOf = (statements: unknown[]) => ({
  lines: {
    iterator: () => ({
      each: (take: (line: { value: string }) => boolean) =>
        [...statements.map(one => JSON.stringify(one)), ''].every(value => take({ value })),
    }),
  },
});

const accountRequests = [
  {
    accountMappingKey: '123456-ILS',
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
      { accountMappingKey: '123456-ILS', fromDate: '2026-10-17', toDate: '2026-12-16' },
      { accountMappingKey: 'gone-USD', fromDate: '2026-10-17', toDate: '2026-12-16' },
    ]);
  });

  it('says which NetSuite account asks', () => {
    const { lib, https } = loadAll([
      { code: 200, body: { data: { netSuiteBankFeedAccounts: [] } } },
      { code: 200, body: { data: { netSuiteBankFeedTransactions: [] } } },
    ]);
    lib.fetchAccounts();
    lib.fetchStatements(accountRequests);
    const posts = https.post.mock.calls as unknown as Array<[{ body: string }]>;
    expect(posts.map(([{ body }]) => JSON.parse(body).variables)).toEqual([
      { netSuiteAccountId: '1234567_SB1' },
      { netSuiteAccountId: '1234567_SB1', requests: lib.toStatementRequests(accountRequests) },
    ]);
  });

  it('asks again for an account that did not fit in one answer', () => {
    const [bank, card] = ['123456-ILS', 'card-1234-ILS'];
    const part = (accountMappingKey: string, id: string | null, continueFrom: string | null) => ({
      ...statement,
      accountMappingKey,
      continueFrom,
      transactions: id ? [{ ...statement.transactions[0], id }] : [],
    });
    const answers = [
      [part(bank, 't-1', '2026-11-01'), part(card, null, '2026-10-17')],
      [part(bank, 't-2', null), part(card, 't-3', '2026-12-01')],
      [part(card, null, null)],
    ];
    const { lib, https } = loadAll(
      answers.map(answer => ({
        code: 200,
        body: { data: { netSuiteBankFeedTransactions: answer } },
      })),
    );
    const ofBoth = [bank, card].map(accountMappingKey => ({
      ...accountRequests[0],
      accountMappingKey,
    }));

    expect(lib.fetchStatements(ofBoth)).toEqual([
      answers[0][0],
      ...answers[1],
      answers[2][0],
    ]);
    const posts = https.post.mock.calls as unknown as Array<[{ body: string }]>;
    const range = { fromDate: '2026-10-17', toDate: '2026-12-16' };
    expect(posts.map(([{ body }]) => JSON.parse(body).variables.requests)).toEqual([
      [
        { accountMappingKey: bank, ...range },
        { accountMappingKey: card, ...range },
      ],
      [
        { accountMappingKey: bank, ...range, continueFrom: '2026-11-01' },
        { accountMappingKey: card, ...range, continueFrom: '2026-10-17' },
      ],
      [{ accountMappingKey: card, ...range, continueFrom: '2026-12-01' }],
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

  it('tells NetSuite which customer paid, and for which invoices', () => {
    const { lib } = loadAll();
    expect(
      lib.toNewTransaction(statement, {
        ...statement.transactions[0],
        amount: 300,
        customerName: 'Example Shoes',
        customerId: '55',
        invoiceNumbers: ['INV7', '<b>'],
      }),
    ).toMatchObject({
      customerName: 'Example Shoes',
      customerReferenceId: '55',
      invoiceReferenceIds: ['INV7', 'b'],
    });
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

  it('downloads the requested statements, and reports an account that failed by a code', () => {
    const { connectivity, log } = loadAll([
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
    const chunks: string[] = context.addDataChunk.mock.calls.map(([{ dataChunk }]) => dataChunk);
    expect(chunks.map(chunk => JSON.parse(chunk))).toEqual([statement, failedStatement]);
    // each on a line of its own, also when NetSuite puts the chunks together
    expect(chunks.join('').match(/\n/g)).toHaveLength(2);
    expect(JSON.parse(context.returnAccountRequestsJSON.mock.calls[0][0].accountsJson)).toEqual([
      accountRequests[0],
      { ...accountRequests[1], errorCode: '2000001400' },
    ]);
    // NetSuite shows its own words for the code, so the reason is in its log
    expect(log.error).toHaveBeenCalledExactlyOnceWith({
      title: 'Accounter bank feed',
      details: 'gone-USD: Unknown account',
    });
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

  it.each([
    ['0000000001', { code: 503, body: 'down' }, 'status 503'],
    ['0000000002', { code: 200, body: { errors: [{ message: 'No access' }] } }, 'No access'],
  ])('fails the import with the code %s when no retry is left', (code, response, reason) => {
    const { connectivity, log } = loadAll([response]);
    const context = {
      accountRequestsJSON: JSON.stringify(accountRequests),
      addDataChunk: vi.fn(),
      returnAccountRequestsJSON: vi.fn(),
      isRetryAllowed: () => false,
      retry: vi.fn(),
    };
    let thrown: unknown;
    try {
      connectivity.getTransactionData(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toEqual({ name: 'BANK_IMPORT_STANDARD_ERROR', message: code });
    expect(log.error).toHaveBeenCalledExactlyOnceWith({
      title: 'Accounter bank feed',
      details: expect.stringContaining(reason),
    });
    expect(context.addDataChunk).not.toHaveBeenCalled();
  });
});

describe('the parser plug-in', () => {
  it('turns the download into account and transaction data, skipping failed accounts', () => {
    const { parser } = loadAll();
    const accountData = { createNewTransaction: vi.fn() };
    const secondPart = {
      ...statement,
      transactions: [{ ...statement.transactions[0], id: 't-2' }],
    };
    const context = {
      inputData: fileOf([statement, failedStatement, secondPart]),
      createAccountData: vi.fn(() => accountData),
    };
    parser.parseData(context);
    expect(context.createAccountData).toHaveBeenCalledTimes(1);
    expect(context.createAccountData).toHaveBeenCalledWith({
      accountId: '123456-ILS',
      dataAsOfDate: '2026-12-16',
      closingBalance: 1500.25,
    });
    expect(accountData.createNewTransaction.mock.calls).toMatchObject([
      [{ uniqueId: 't-1', amount: -120.5, transactionTypeCode: 'DEBIT' }],
      [{ uniqueId: 't-2' }],
    ]);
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

  it('offers no configuration page, which NetSuite would show as an error', () => {
    expect(loadAll().parser).not.toHaveProperty('getConfigurationPageUrl');
  });
});
