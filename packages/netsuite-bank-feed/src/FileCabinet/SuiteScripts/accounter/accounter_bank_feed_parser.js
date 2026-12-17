/**
 * Accounter bank feed: Financial Institution Parser Plug-in. Turns what the Accounter bank feed
 * connectivity plug-in downloaded into NetSuite's account and transaction data. Statements that
 * Accounter failed to read are left out; the connectivity plug-in reports their failure reasons.
 *
 * SuiteScript 2.0, so ES5 only.
 *
 * @NApiVersion 2.x
 * @NScriptType fiParserPlugin
 * @NModuleScope SameAccount
 */
define(['./accounter_bank_feed_lib'], function (lib) {
  function parseData(context) {
    var data = JSON.parse(context.inputData.getContents());
    var statements = data.statements || [];
    for (var i = 0; i < statements.length; i++) {
      var statement = statements[i];
      if (statement.failureReason) {
        continue;
      }
      var accountData = context.createAccountData(lib.toAccountData(statement));
      for (var j = 0; j < statement.transactions.length; j++) {
        accountData.createNewTransaction(
          lib.toNewTransaction(statement, statement.transactions[j])
        );
      }
    }
  }

  function getStandardTransactionCodes(context) {
    for (var i = 0; i < lib.STANDARD_TRANSACTION_CODES.length; i++) {
      context.createNewStandardTransactionCode(lib.STANDARD_TRANSACTION_CODES[i]);
    }
  }

  /** Expense codes are for corporate card imports; a bank feed has none */
  function getExpenseCodes() {}

  /** Nothing to configure */
  function getConfigurationPageUrl(context) {
    context.configurationPageUrl = '';
  }

  return {
    parseData: parseData,
    getStandardTransactionCodes: getStandardTransactionCodes,
    getExpenseCodes: getExpenseCodes,
    getConfigurationPageUrl: getConfigurationPageUrl,
  };
});
