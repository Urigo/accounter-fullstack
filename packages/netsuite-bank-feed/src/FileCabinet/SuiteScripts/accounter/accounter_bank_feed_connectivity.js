/**
 * Accounter bank feed: Financial Institution Connectivity Plug-in. NetSuite runs it when a bank data
 * import starts (daily, or with Update Imported Bank Data) and when the Account Linking subtab of
 * the format profile opens. It lists Accounter's bank accounts and cards, and downloads their
 * transactions; the Accounter bank feed parser plug-in turns the download into NetSuite's bank data.
 *
 * SuiteScript 2.0, so ES5 only.
 *
 * @NApiVersion 2.x
 * @NScriptType fiConnectivityPlugin
 * @NModuleScope SameAccount
 */
define(['N/error', 'N/log', './accounter_bank_feed_lib'], function (error, log, lib) {
  var RETRY_MINUTES = 30;
  /** NetSuite refuses a reason that is too long */
  var MAX_REASON_LENGTH = 300;

  /** What went wrong, for the administrator: NetSuite shows only its own words for a code */
  function logProblem(details) {
    log.error({ title: 'Accounter bank feed', details: details });
  }

  /** Retries later when NetSuite allows it, else fails the import with NetSuite's code for it */
  function retryOrThrow(context, cause) {
    var reason = cause && cause.message ? cause.message : String(cause);
    logProblem(reason);
    if (context.isRetryAllowed && context.isRetryAllowed()) {
      context.retry({
        deltaMinutesLater: RETRY_MINUTES,
        currentFailureReason: reason.slice(0, MAX_REASON_LENGTH),
      });
      return;
    }
    throw error.create({
      name: 'BANK_IMPORT_STANDARD_ERROR',
      message: (cause && cause.importErrorCode) || lib.ERROR_CODES.NO_CONNECTION,
    });
  }

  /** Nothing to configure on the format profile: the API key is an API secret */
  function getConfigurationIFrameUrl(context) {
    context.configurationIFrameUrl = '';
  }

  function getAccounts(context) {
    var accounts;
    try {
      accounts = lib.fetchAccounts();
    } catch (cause) {
      retryOrThrow(context, cause);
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
    } catch (cause) {
      retryOrThrow(context, cause);
      return;
    }
    // one on each line: the parser reads line by line, since a long history does not fit in memory
    for (var i = 0; i < statements.length; i++) {
      if (statements[i].failureReason) {
        logProblem(statements[i].accountMappingKey + ': ' + statements[i].failureReason);
      }
      context.addDataChunk({ dataChunk: JSON.stringify(statements[i]) + '\n' });
    }
    context.returnAccountRequestsJSON({
      accountsJson: JSON.stringify(lib.withErrorCodes(accountRequests, statements)),
    });
  }

  return {
    getConfigurationIFrameUrl: getConfigurationIFrameUrl,
    getAccounts: getAccounts,
    getTransactionData: getTransactionData,
  };
});
