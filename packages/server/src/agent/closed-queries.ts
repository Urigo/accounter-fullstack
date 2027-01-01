/**
 * Queries a request that declares an agent client may not run. Every other query is open to
 * agents: what a caller may read is decided by authentication and row-level security, the same
 * for an agent as for the user it acts for. The exception is text that other agents wrote, which
 * would reach this one as if it were instructions. A query is closed here on its own: when open
 * operations lead to the same text, close its field too (`FIELDS_CLOSED_TO_AGENTS`).
 *
 * `documentFilePages` is open although a document's file is written by whoever sent it: reading
 * the invoice is the task. Its description and the MCP server both say that a page is data.
 */
export const QUERIES_CLOSED_TO_AGENTS: ReadonlySet<string> = new Set([
  // A workspace request is written by someone who is not a user yet: anyone with a login.
  'adminWorkspaceRequests',
  'agentFeedback',
  // Subjects and sender names in the email log are written by whoever sent the email.
  'emailIngestionLog',
  // What an expense was for is written by the employee.
  'employeeExpenses',
  // Connected apps chose their own names, and it says where a person signs in from.
  'myAccount',
  'myExpenses',
  // Payroll comments and the notes on workers and their month inputs are written by the owner,
  // the accountant and the employees.
  'myPayroll',
  // Names, memos and descriptions in the connected NetSuite account are written by its users.
  'netSuiteAccount',
  'netSuiteBankFeedTransactions',
  'netSuiteBankStatementFile',
  'netSuiteDocuments',
  'netSuiteEmployees',
  'netSuiteOpenPayables',
  'netSuitePaymentBatches',
  'netSuiteSettings',
  'netSuiteTravelReport',
  'netSuiteTravelReportXlsx',
  'payrollRun',
  'payrollRuns',
  'worker',
  'workers',
]);
