/**
 * Demo Data Validation Script
 *
 * Validates the integrity of seeded demo data with comprehensive ledger validation.
 *
 * Validation Checks:
 * - Admin business entity exists
 * - Charge count matches expected
 * - The demo company (`company/`): its rows are all there, its payroll months are finalized, and
 *   where a ledger was generated it balances for every charge that is meant to be complete
 * - Ledger records for each use-case:
 *   - Per-record internal balance (FR1)
 *   - Aggregate balance (FR2)
 *   - Entity-level balance (FR3)
 *   - No orphaned amounts (FR4)
 *   - Positive amounts only (FR5)
 *   - Foreign currency consistency (FR6)
 *   - Valid dates (FR7)
 *   - Record count matches (FR8)
 *
 * Exit codes:
 * - 0: All validations passed
 * - 1: Validation errors found or database connection failed
 */
import pg from 'pg';
import { loadEnvFiles } from '../shared/helpers/env-files.js';
import { buildDemoCompany } from './company/index.js';
import { makeUUID } from './helpers/deterministic-uuid.js';
import { getAllUseCases } from './use-cases/index.js';
import { validateLedgerRecords } from './validators/ledger-validators.js';
import type { LedgerRecord, ValidationContext } from './validators/types.js';

loadEnvFiles(['.env', '../../.env']);

const DEFAULT_CURRENCY = 'ILS';
const BALANCE_TOLERANCE = 0.005;

/**
 * Main validation function - connects to DB and runs all checks
 */
async function validateDemoData() {
  const client = new pg.Client({
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    host: process.env.POSTGRES_HOST,
    port: parseInt(process.env.POSTGRES_PORT || '5432'),
    database: process.env.POSTGRES_DB,
    ssl: process.env.POSTGRES_SSL === '1',
  });

  const errors: string[] = [];

  try {
    await client.connect();

    // 0. Pin the RLS context before reading anything.
    //
    // Every table this script reads is `FORCE ROW LEVEL SECURITY`, and
    // `get_current_business_id()` RAISES when `app.current_business_id` is unset -- so
    // without this the very first SELECT below aborts with P0001 on any non-superuser
    // connection (dev and CI connect as the `postgres` superuser and bypass RLS, which is
    // why this is invisible locally). The id is derived exactly as `seedAdminCore` derives
    // it, and every demo row is owned by that business.
    await client.query(`SELECT set_config('app.current_business_id', $1, false)`, [
      makeUUID('business', 'Admin Business'),
    ]);

    // 1. Admin business exists. By id: the demo company names it after itself.
    const company = buildDemoCompany();
    const adminCheck = await client.query(
      `SELECT id FROM accounter_schema.financial_entities WHERE type = 'business' AND id = $1`,
      [company.ownerId],
    );
    if (adminCheck.rows.length === 0) {
      errors.push('Admin business entity missing');
    }

    // 2. Charge count reconciliation: the use-cases and the demo company
    const useCases = getAllUseCases();
    const expectedChargeCount =
      useCases.reduce((sum, uc) => sum + uc.fixtures.charges.length, 0) + company.charges.length;
    const actualChargeCount = await client.query(`SELECT COUNT(*) FROM accounter_schema.charges`);
    if (parseInt(actualChargeCount.rows[0].count) !== expectedChargeCount) {
      errors.push(
        `Charge count mismatch: expected ${expectedChargeCount}, got ${actualChargeCount.rows[0].count}`,
      );
    }

    // 3. Comprehensive ledger validation for all use-cases with expectations (FR9)
    const useCasesWithExpectations = useCases.filter(uc => uc.expectations);

    console.log(
      `\nValidating ledger records for ${useCasesWithExpectations.length} use-case(s)...`,
    );

    let ledgerRecordsExist = false;

    for (const useCase of useCasesWithExpectations) {
      // Get all charges for this use-case
      const chargeIds = useCase.fixtures.charges.map(c => c.id);

      // Fetch all ledger records for these charges
      const ledgerRecords = await client.query<LedgerRecord>(
        `SELECT * FROM accounter_schema.ledger_records WHERE charge_id = ANY($1) ORDER BY created_at`,
        [chargeIds],
      );

      if (ledgerRecords.rows.length === 0) {
        // Ledger generation is separate from seeding - this is expected
        console.log(`  ⚠ ${useCase.id}: no ledger records (ledger generation not run)`);
        continue;
      }

      ledgerRecordsExist = true;

      // Create validation context
      const context: ValidationContext = {
        useCaseId: useCase.id,
        defaultCurrency: DEFAULT_CURRENCY,
        tolerance: BALANCE_TOLERANCE,
      };

      // Run comprehensive validation
      const validationErrors = validateLedgerRecords(
        ledgerRecords.rows,
        useCase.expectations!.ledgerRecordCount,
        context,
      );

      errors.push(...validationErrors);

      // Log progress
      if (validationErrors.length === 0) {
        console.log(`  ✓ ${useCase.id} (${ledgerRecords.rows.length} records)`);
      } else {
        console.log(`  ✗ ${useCase.id} (${validationErrors.length} error(s))`);
      }
    }

    if (!ledgerRecordsExist) {
      console.log(
        '  ℹ️  Ledger records not found. Run ledger generation to create and validate ledger entries.',
      );
    }

    // 4. The demo company: every row the generator produces is in the database. Ids are
    // deterministic, so the rows are counted by id rather than by owner.
    const expectedRows: [table: string, column: string, ids: string[]][] = [
      ['charges', 'id', company.charges.map(charge => charge.id)],
      ['transactions', 'id', company.transactions.map(transaction => transaction.id)],
      ['documents', 'id', company.documents.map(document => document.id)],
      ['businesses', 'id', company.businesses.map(business => business.id)],
      ['employees', 'business_id', company.payroll.employees.map(employee => employee.id)],
      ['payroll_runs', 'id', company.payroll.months.map(month => month.runId)],
      [
        'payslips',
        'id',
        company.payroll.months.flatMap(month => month.payslips.map(payslip => payslip.id)),
      ],
    ];
    for (const [table, column, ids] of expectedRows) {
      const found = await client.query(
        `SELECT COUNT(*) FROM accounter_schema.${table} WHERE ${column} = ANY($1::uuid[])`,
        [ids],
      );
      if (parseInt(found.rows[0].count) !== ids.length) {
        errors.push(
          `Demo company ${table}: expected ${ids.length} rows, found ${found.rows[0].count}`,
        );
      }
    }
    const openRuns = await client.query(
      `SELECT COUNT(*) FROM accounter_schema.payroll_runs
       WHERE id = ANY($1::uuid[]) AND status <> 'FINALIZED'`,
      [company.payroll.months.map(month => month.runId)],
    );
    if (parseInt(openRuns.rows[0].count) !== 0) {
      errors.push(`Demo company: ${openRuns.rows[0].count} payroll run(s) are not finalized`);
    }

    // The seed writes no ledger (the server generates it). Where one was generated, the charges
    // that are meant to be complete must each balance in local currency.
    const completeChargeIds = company.charges
      .filter(charge => !charge.attention)
      .map(charge => charge.id);
    const unbalanced = await client.query<{ charge_id: string; difference: string }>(
      `SELECT charge_id,
              SUM(COALESCE(debit_local_amount1, 0) + COALESCE(debit_local_amount2, 0)) -
              SUM(COALESCE(credit_local_amount1, 0) + COALESCE(credit_local_amount2, 0)) AS difference
       FROM accounter_schema.ledger_records
       WHERE charge_id = ANY($1::uuid[])
       GROUP BY charge_id
       HAVING ABS(
         SUM(COALESCE(debit_local_amount1, 0) + COALESCE(debit_local_amount2, 0)) -
         SUM(COALESCE(credit_local_amount1, 0) + COALESCE(credit_local_amount2, 0))
       ) > $2`,
      [completeChargeIds, BALANCE_TOLERANCE],
    );
    for (const row of unbalanced.rows) {
      const charge = company.charges.find(candidate => candidate.id === row.charge_id);
      errors.push(
        `Demo company charge "${charge?.key}": ledger debits and credits differ by ${row.difference}`,
      );
    }
    const withLedger = await client.query(
      `SELECT COUNT(DISTINCT charge_id) FROM accounter_schema.ledger_records
       WHERE charge_id = ANY($1::uuid[])`,
      [completeChargeIds],
    );
    console.log(
      `  Demo company: ${company.charges.length} charges, ` +
        `${withLedger.rows[0].count} of ${completeChargeIds.length} complete charges have a ledger`,
    );

    // 5. VAT row present (percentage stored as decimal 0.17 for 17%)
    const vatCheck = await client.query(
      `SELECT 1 FROM accounter_schema.vat_value WHERE percentage = 0.17`,
    );
    if (vatCheck.rows.length === 0) {
      errors.push('VAT default (17%) missing');
    }

    // Report errors or success
    if (errors.length > 0) {
      console.error('❌ Validation failed:');
      for (const err of errors) console.error(`  - ${err}`);
      process.exit(1);
    }

    console.log('✅ Demo data validation passed');
  } catch (error) {
    console.error('❌ Validation error:', error);
    process.exit(1);
  } finally {
    await client.end();
  }
}

validateDemoData();
