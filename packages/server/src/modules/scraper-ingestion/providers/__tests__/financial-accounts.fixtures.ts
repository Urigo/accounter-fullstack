import type { Pool } from 'pg';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../../__tests__/helpers/seed-helpers.js';
import type { FinancialAccountType } from '../../helpers/account-setup.helper.js';

/**
 * Accounts and businesses for the scraper-ingestion suites. Every upload now checks that the
 * accounts it names are set up before storing anything, so a suite has to set them up first.
 *
 * Suites run in parallel against one database as a superuser, which bypasses row-level security:
 * an account one suite sets up is visible to all of them. Tests that need an account to be
 * missing, or set up in one particular way, use a number of their own ({@link uniqueNumber}).
 */

/**
 * A random number of the given length. Another suite is unlikely to use it, but may: use
 * {@link unusedNumber} when a test needs the number to be absent.
 */
export function uniqueNumber(digits = 9): number {
  const min = 10 ** (digits - 1);
  return min + Math.floor(Math.random() * (9 * min));
}

/** A number, as {@link uniqueNumber}, that no account in the database has yet. */
export async function unusedNumber(pool: Pool, digits = 9): Promise<number> {
  for (;;) {
    const candidate = uniqueNumber(digits);
    const { rowCount } = await pool.query(
      `SELECT 1 FROM accounter_schema.financial_accounts WHERE account_number = $1`,
      [String(candidate)],
    );
    if (rowCount === 0) return candidate;
  }
}

/** A business that owns itself, as a tenant does. */
export async function createTestBusiness(pool: Pool, name: string): Promise<string> {
  const client = await pool.connect();
  try {
    const { id } = await ensureFinancialEntity(client, { name, type: 'business' });
    await ensureBusinessForEntity(client, id, { ownerId: id });
    await client.query(
      `UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`,
      [id],
    );
    return id;
  } finally {
    client.release();
  }
}

export type TestAccount = {
  accountNumber: string | number;
  type: FinancialAccountType;
  ownerId: string;
  /** The legacy `owner` column; defaults to `ownerId`. */
  owner?: string | null;
  /** Adds bank details (`financial_bank_accounts`) when given. */
  bankNumber?: number;
  branchNumber?: number;
};

/** Sets up an account, and its bank details when a bank number is given. Returns its id. */
export async function setUpAccount(pool: Pool, account: TestAccount): Promise<string> {
  const {
    rows: [{ id }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.financial_accounts (account_number, type, owner, owner_id)
     VALUES ($1, $2::accounter_schema.financial_account_type, $3, $4)
     RETURNING id`,
    [
      String(account.accountNumber),
      account.type,
      account.owner === undefined ? account.ownerId : account.owner,
      account.ownerId,
    ],
  );
  if (account.bankNumber !== undefined) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_bank_accounts (id, bank_number, branch_number, owner_id)
       VALUES ($1, $2, $3, $4)`,
      [id, account.bankNumber, account.branchNumber ?? 0, account.ownerId],
    );
  }
  return id;
}

/** Removes the accounts a business set up; their bank details cascade. */
export async function removeAccountsOf(pool: Pool, ownerId: string): Promise<void> {
  await pool.query(`DELETE FROM accounter_schema.financial_accounts WHERE owner_id = $1`, [
    ownerId,
  ]);
}
