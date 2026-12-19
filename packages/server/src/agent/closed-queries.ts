/**
 * Queries a request that declares an agent client may not run. Every other query is open to
 * agents: what a caller may read is decided by authentication and row-level security, the same
 * for an agent as for the user it acts for. The exception is text that other agents wrote, which
 * would reach this one as if it were instructions.
 */
export const QUERIES_CLOSED_TO_AGENTS: ReadonlySet<string> = new Set([
  'agentFeedback',
  // Subjects and sender names in the email log are written by whoever sent the email.
  'emailIngestionLog',
  // Payroll comments and the notes on workers and their month inputs are written by the owner,
  // the accountant and the employees.
  'myPayroll',
  // Names, memos and descriptions in the connected NetSuite account are written by its users.
  'netSuiteAccount',
  'payrollRun',
  'payrollRuns',
  'worker',
  'workers',
]);
