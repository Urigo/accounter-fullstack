/**
 * Fields a request that declares an agent client may not select, whatever it gets to them through:
 * what the owner, the accountant and the employees write to one another in payroll records. An
 * agent would read it as if it were instructions. Closing queries (`QUERIES_CLOSED_TO_AGENTS`) does
 * not cover it, because queries that are open lead to the same records (`payrollPreview`, the
 * payroll run of a salary charge), and so does what a mutation returns.
 *
 * Only reading is closed. An agent may write a note, and one that it leaves out stays as it is.
 */
export const FIELDS_CLOSED_TO_AGENTS: ReadonlySet<string> = new Set([
  'EmployeeFundAccount.notes',
  'EmployeeLeaveBalance.note',
  'EmployeeTaxProfile.notes',
  'EmployeeTerms.notes',
  'PayrollLeaveDay.note',
  'PayrollMonthInputs.employeeNote',
  'PayrollMonthInputs.ownerNote',
  'PayrollRun.comments',
  'TaxCoordinationCertificate.notes',
  'Worker.notes',
]);
