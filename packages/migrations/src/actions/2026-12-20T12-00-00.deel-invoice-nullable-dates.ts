/**
 * Deel returns `''` for due_date / paid_at on an invoice that has none. Drop NOT NULL on both
 * columns so the converter can store those as NULL instead of failing the insert.
 *
 * Roll back by hand (after giving NULL rows a date):
 * `ALTER TABLE accounter_schema.deel_invoices ALTER COLUMN due_date SET NOT NULL, ALTER COLUMN
 * paid_at SET NOT NULL;`
 */
export default {
  name: '2026-12-20T12-00-00.deel-invoice-nullable-dates.sql',
  run: ({ sql }) => sql`
ALTER TABLE accounter_schema.deel_invoices
  ALTER COLUMN due_date DROP NOT NULL,
  ALTER COLUMN paid_at DROP NOT NULL;
`,
};
