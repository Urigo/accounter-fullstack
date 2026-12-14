import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Two amounts of a payslip that a salary record could not hold:
 *
 * - `reserve_duty_pay`: pay for days of reserve duty (Hebrew: תגמולי מילואים). The employer pays
 *   it with the salary and Bituach Leumi refunds the employer later, on a charge of its own. It is
 *   part of the gross, so the salary ledger books it with the salary expense.
 * - `voluntary_deductions`: deductions from the net that settle what the employee owes the
 *   employer, such as the repayment of an advance (Hebrew: ניכויי רשות, החזר מקדמה). The employee
 *   is transferred the net less these. The ledger still credits the employee with the full net;
 *   the smaller transfer leaves the deduction to close the employee's debt, which the advance's
 *   own charge booked.
 */
export default {
  name: '2026-12-18T17-00-00.salary-reserve-duty-and-deductions.sql',
  run: ({ sql }) => sql`
    alter table accounter_schema.salaries
      add column reserve_duty_pay numeric(9, 2),
      add column voluntary_deductions numeric(9, 2);
`,
} satisfies MigrationExecutor;
