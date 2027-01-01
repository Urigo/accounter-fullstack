/**
 * Accounter bank feed: Financial Institution Parser Plug-in. Turns what the Accounter bank feed
 * connectivity plug-in downloaded into NetSuite's account and transaction data. Statements that
 * Accounter failed to read are left out; the connectivity plug-in reports them.
 *
 * SuiteScript 2.0, so ES5 only.
 *
 * @NApiVersion 2.x
 * @NScriptType fiParserPlugin
 * @NModuleScope SameAccount
 */
define(['./accounter_bank_feed_lib'], function (lib) {
  /** An account whose statement came in parts gets the transactions of them all */
  function addStatement(context, accountData, statement) {
    var key = statement.accountMappingKey;
    if (statement.failureReason) {
      return;
    }
    if (!accountData[key]) {
      accountData[key] = context.createAccountData(lib.toAccountData(statement));
    }
    for (var i = 0; i < statement.transactions.length; i++) {
      accountData[key].createNewTransaction(
        lib.toNewTransaction(statement, statement.transactions[i])
      );
    }
  }

  function parseData(context) {
    var accountData = {};
    context.inputData.lines.iterator().each(function (line) {
      if (line.value) {
        addStatement(context, accountData, JSON.parse(line.value));
      }
      return true;
    });
  }

  function getStandardTransactionCodes(context) {
    for (var i = 0; i < lib.STANDARD_TRANSACTION_CODES.length; i++) {
      context.createNewStandardTransactionCode(lib.STANDARD_TRANSACTION_CODES[i]);
    }
  }

  /** Expense codes are for corporate card imports; a bank feed has none */
  function getExpenseCodes() {}

  // No getConfigurationPageUrl: there is nothing to configure, and NetSuite shows "Parser
  // Configuration Error" on the format profile when that function gives it no address.
  return {
    parseData: parseData,
    getStandardTransactionCodes: getStandardTransactionCodes,
    getExpenseCodes: getExpenseCodes,
  };
});
