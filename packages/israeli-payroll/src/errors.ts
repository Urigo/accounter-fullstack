/** Thrown when no rules exist for a month, or a rules table is malformed. */
export class PayrollRulesError extends Error {
  override name = 'PayrollRulesError';
}

/** Thrown for invalid input; `issues` lists every problem with its path. */
export class PayrollInputError extends Error {
  override name = 'PayrollInputError';
  constructor(
    message: string,
    readonly issues: string[] = [message],
  ) {
    super(issues.length > 1 ? `${message}\n- ${issues.join('\n- ')}` : message);
  }
}
