/**
 * Accounter bank feed: what the connectivity and parser plug-ins share. Calls Accounter's GraphQL
 * API with an API key of the netsuite_bank_feed role, kept in a NetSuite API secret.
 *
 * SuiteScript 2.0, so ES5 only: no let/const, arrow functions, template literals or trailing commas
 * in calls. The tests in ../../../../__tests__ parse this file as ES5.
 *
 * @NApiVersion 2.x
 * @NModuleScope SameAccount
 */
define(['N/https', 'N/runtime'], function (https, runtime) {
  /** Set before deploying: the GraphQL endpoint of the Accounter server */
  var ACCOUNTER_GRAPHQL_URL = 'https://accounter.example.com/graphql';
  /** The API secret (Setup > Company > API Secrets) that holds the Accounter API key */
  var API_KEY_SECRET_ID = 'custsecret_accounter_bank_feed_key';

  var ACCOUNTS_QUERY =
    'query NetSuiteBankFeedAccounts($netSuiteAccountId: String) {' +
    ' netSuiteBankFeedAccounts(netSuiteAccountId: $netSuiteAccountId) {' +
    ' accountMappingKey displayName accountType currency groupName lastUpdated } }';

  var TRANSACTIONS_QUERY =
    'query NetSuiteBankFeedTransactions(' +
    '$netSuiteAccountId: String, $requests: [NetSuiteBankFeedRequest!]!) {' +
    ' netSuiteBankFeedTransactions(netSuiteAccountId: $netSuiteAccountId, requests: $requests) {' +
    ' accountMappingKey currency failureReason closingBalance dataAsOfDate continueFrom' +
    ' transactions { id date amount transactionTypeCode payee memo reference' +
    ' customerName customerId invoiceNumbers } } }';

  /** The bank data types NetSuite maps each code Accounter sends to */
  var STANDARD_TRANSACTION_CODES = [
    { transactionCode: 'CREDIT', transactionType: 'CREDIT' },
    { transactionCode: 'DEBIT', transactionType: 'DEBIT' },
    { transactionCode: 'FEE', transactionType: 'FEE' },
  ];

  /**
   * NetSuite's codes for what can go wrong. It shows its own words for each, which send the
   * administrator to the Execution Log, and is about to drop the words that a plug-in gives.
   */
  var ERROR_CODES = {
    NO_CONNECTION: '0000000001',
    NO_DATA: '0000000002',
    ACCOUNT_UNAVAILABLE: '2000001400',
  };

  /** An answer that Accounter refused: it was reached, and gave no data */
  function refusal(message) {
    var error = new Error(message);
    error.importErrorCode = ERROR_CODES.NO_DATA;
    return error;
  }

  function graphql(query, requests) {
    // which account this is, since Accounter remembers what each one has read
    var variables = { netSuiteAccountId: runtime.accountId, requests: requests };
    var response = https.post({
      url: ACCOUNTER_GRAPHQL_URL,
      body: JSON.stringify({ query: query, variables: variables }),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-Key': https.createSecureString({ input: '{' + API_KEY_SECRET_ID + '}' }),
      },
    });
    var body;
    try {
      body = JSON.parse(response.body);
    } catch (e) {
      throw new Error(
        'Accounter answered status ' + response.code + ' with a body that is not JSON'
      );
    }
    if (body.errors && body.errors.length) {
      var messages = [];
      for (var i = 0; i < body.errors.length; i++) {
        messages.push(body.errors[i].message);
      }
      throw refusal('Accounter refused the request: ' + messages.join('; '));
    }
    if (response.code < 200 || response.code >= 300 || !body.data) {
      throw new Error('Accounter answered status ' + response.code);
    }
    return body.data;
  }

  function fetchAccounts() {
    return graphql(ACCOUNTS_QUERY).netSuiteBankFeedAccounts;
  }

  /** NetSuite's account requests, as Accounter takes them: dates without the time */
  function toStatementRequests(accountRequests) {
    var requests = [];
    for (var i = 0; i < accountRequests.length; i++) {
      requests.push({
        accountMappingKey: accountRequests[i].accountMappingKey,
        fromDate: String(accountRequests[i].dataStartTime).slice(0, 10),
        toDate: String(accountRequests[i].dataEndTime).slice(0, 10),
      });
    }
    return requests;
  }

  /**
   * What Accounter has for NetSuite's account requests. An answer holds only so many transactions,
   * and says from which day an account that has more goes on: that one comes in parts.
   */
  function fetchStatements(accountRequests) {
    var requests = toStatementRequests(accountRequests);
    var statements = [];
    while (requests.length) {
      var answer = graphql(TRANSACTIONS_QUERY, requests).netSuiteBankFeedTransactions;
      var rest = [];
      for (var i = 0; i < answer.length; i++) {
        var statement = answer[i];
        if (statement.continueFrom) {
          rest.push({
            accountMappingKey: statement.accountMappingKey,
            fromDate: requests[i].fromDate,
            toDate: requests[i].toDate,
            continueFrom: statement.continueFrom,
          });
        }
        // one that was not begun yet comes whole with the next answer
        if (!statement.continueFrom || statement.transactions.length) {
          statements.push(statement);
        }
      }
      requests = rest;
    }
    return statements;
  }

  /** NetSuite's account requests, those that Accounter could not read with an error code */
  function withErrorCodes(accountRequests, statements) {
    var failed = {};
    for (var i = 0; i < statements.length; i++) {
      if (statements[i].failureReason) {
        failed[statements[i].accountMappingKey] = true;
      }
    }
    var result = [];
    for (var j = 0; j < accountRequests.length; j++) {
      var request = accountRequests[j];
      var copy = {
        accountMappingKey: request.accountMappingKey,
        dataStartTime: request.dataStartTime,
        dataEndTime: request.dataEndTime,
      };
      if (failed[request.accountMappingKey]) {
        copy.errorCode = ERROR_CODES.ACCOUNT_UNAVAILABLE;
      }
      result.push(copy);
    }
    return result;
  }

  /** NetSuite refuses values that look like HTML tags */
  function cleanText(value) {
    if (value === null || value === undefined) {
      return undefined;
    }
    var text = String(value).replace(/[<>]/g, ' ').trim();
    return text.length ? text : undefined;
  }

  /** Copies the properties that have a value: NetSuite's setters take no nulls */
  function compact(object) {
    var result = {};
    for (var key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        if (object[key] !== null && object[key] !== undefined) {
          result[key] = object[key];
        }
      }
    }
    return result;
  }

  /** The options of createAccountData for a statement that was read */
  function toAccountData(statement) {
    return compact({
      accountId: statement.accountMappingKey,
      dataAsOfDate: statement.dataAsOfDate,
      closingBalance: statement.closingBalance,
    });
  }

  /** The invoice numbers a receipt pays, or undefined when none is known */
  function invoiceReferences(transaction) {
    var numbers = [];
    var known = transaction.invoiceNumbers || [];
    for (var i = 0; i < known.length; i++) {
      var number = cleanText(known[i]);
      if (number) {
        numbers.push(number);
      }
    }
    return numbers.length ? numbers : undefined;
  }

  /** The options of createNewTransaction for one Accounter transaction */
  function toNewTransaction(statement, transaction) {
    return compact({
      date: transaction.date,
      amount: transaction.amount,
      transactionTypeCode: transaction.transactionTypeCode,
      uniqueId: transaction.id,
      id: cleanText(transaction.reference),
      payee: cleanText(transaction.payee),
      currency: statement.currency,
      memo: cleanText(transaction.memo),
      customerReferenceId: transaction.customerId,
      customerName: cleanText(transaction.customerName),
      invoiceReferenceIds: invoiceReferences(transaction),
    });
  }

  return {
    ACCOUNTER_GRAPHQL_URL: ACCOUNTER_GRAPHQL_URL,
    API_KEY_SECRET_ID: API_KEY_SECRET_ID,
    ERROR_CODES: ERROR_CODES,
    STANDARD_TRANSACTION_CODES: STANDARD_TRANSACTION_CODES,
    fetchAccounts: fetchAccounts,
    fetchStatements: fetchStatements,
    toStatementRequests: toStatementRequests,
    withErrorCodes: withErrorCodes,
    toAccountData: toAccountData,
    toNewTransaction: toNewTransaction,
    cleanText: cleanText,
  };
});
