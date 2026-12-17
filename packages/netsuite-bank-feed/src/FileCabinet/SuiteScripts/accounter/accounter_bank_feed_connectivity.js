/**
 * Accounter bank feed: Financial Institution Connectivity Plug-in. NetSuite runs it when a bank data
 * import starts (daily, or with Update Imported Bank Data) and when the Account Linking subtab of
 * the format profile opens. It lists Accounter's bank accounts and downloads their transactions;
 * the Accounter bank feed parser plug-in turns the download into NetSuite's bank data.
 *
 * SuiteScript 2.0, so ES5 only.
 *
 * @NApiVersion 2.x
 * @NScriptType fiConnectivityPlugin
 * @NModuleScope SameAccount
 */
define(['N/log', './accounter_bank_feed_lib'], function (log, lib) {
  var RETRY_MINUTES = 30;

  /** Retries later when NetSuite allows it, else fails the import with the reason */
  function retryOrThrow(context, error) {
    var reason = error && error.message ? error.message : String(error);
    log.error({ title: 'Accounter bank feed', details: reason });
    if (context.isRetryAllowed && context.isRetryAllowed()) {
      context.retry({ deltaMinutesLater: RETRY_MINUTES, currentFailureReason: reason });
      return;
    }
    throw error;
  }

  /** Nothing to configure on the format profile: the API key is an API secret */
  function getConfigurationIFrameUrl(context) {
    context.configurationIFrameUrl = '';
  }

  function getAccounts(context) {
    var accounts;
    try {
      accounts = lib.fetchAccounts();
    } catch (error) {
      retryOrThrow(context, error);
      return;
    }
    for (var i = 0; i < accounts.length; i++) {
      context.addAccount({
        accountMappingKey: accounts[i].accountMappingKey,
        displayName: accounts[i].displayName,
        accountType: accounts[i].accountType,
        currency: accounts[i].currency,
        groupName: accounts[i].groupName,
        lastUpdated: accounts[i].lastUpdated,
      });
    }
  }

  function getTransactionData(context) {
    var accountRequests = JSON.parse(context.accountRequestsJSON || '[]');
    if (!accountRequests.length) {
      return;
    }
    var statements;
    try {
      statements = lib.fetchStatements(accountRequests);
    } catch (error) {
      retryOrThrow(context, error);
      return;
    }
    context.addDataChunk({ dataChunk: JSON.stringify({ statements: statements }) });
    context.returnAccountRequestsJSON({
      accountsJson: JSON.stringify(lib.withFailureReasons(accountRequests, statements)),
    });
  }

  return {
    getConfigurationIFrameUrl: getConfigurationIFrameUrl,
    getAccounts: getAccounts,
    getTransactionData: getTransactionData,
  };
});
