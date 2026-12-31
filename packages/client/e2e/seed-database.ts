/**
 * Recreates the e2e database: drops it, migrates a fresh one to the latest migration, then seeds
 * the admin business, the dev-auth user and the charges in `data.ts`.
 *
 * Run before the server starts (see `playwright.config.ts`), so every run starts from the same
 * state, including after a test that writes (the merge test).
 *
 *   node --import ../../scripts/register-esm.js e2e/seed-database.ts
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createPool } from 'slonik';
import { runPGMigrations } from '../../migrations/src/run-pg-migrations.js';
import { seedAdminCore } from '../../server/scripts/seed-admin-context.js';
import { seedCountries } from '../../server/src/modules/countries/helpers/seed-countries.helper.js';
import {
  addDays,
  CHARGE_GROUPS,
  MEMBERS,
  STATEMENT_ACCOUNTS,
  STATEMENTS,
  TAGGABLE,
  TAX_DOCUMENT,
  TRIP,
  WORKER,
  type ChargeGroup,
} from './data.js';
import { assertE2eDatabase, E2E_USER_ID, e2eDatabase } from './env.js';

async function recreateDatabase(): Promise<void> {
  const admin = new pg.Client({ ...e2eDatabase, database: 'postgres' });
  await admin.connect();
  try {
    // `assertE2eDatabase` restricts the name to `*_e2e`, so quoting it is enough.
    await admin.query(`DROP DATABASE IF EXISTS "${e2eDatabase.database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${e2eDatabase.database}"`);
  } finally {
    await admin.end();
  }
}

async function migrate(): Promise<void> {
  const { user, password, host, port, database } = e2eDatabase;
  const slonik = await createPool(
    `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`,
  );
  try {
    await runPGMigrations({ slonik });
  } finally {
    await slonik.end();
  }
}

async function insertBusiness(client: pg.Client, ownerId: string, name: string): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3)`,
    [id, name, ownerId],
  );
  await client.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
    id,
    ownerId,
  ]);
  return id;
}

/**
 * Makes the transaction of a charge one that a bank listed with the account's balance after it, for
 * the balance report. Only the bank's own row carries a balance the server reads.
 */
async function seedBankBalance(
  client: pg.Client,
  description: string,
  date: string,
  balance: number,
): Promise<void> {
  // Its trigger would add a transaction of its own; the seeded one takes the row instead.
  await client.query(
    'ALTER TABLE accounter_schema.poalim_ils_account_transactions DISABLE TRIGGER USER',
  );
  const { rows: bankRows } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_ils_account_transactions (
       event_date, formatted_event_date, serial_number, activity_type_code, activity_description,
       text_code, reference_number, reference_catenated_number, value_date, formatted_value_date,
       event_amount, event_activity_type_code, current_balance, internal_link_code,
       original_event_create_date, transaction_type, data_group_code, expanded_event_date,
       executing_branch_number, event_id, different_date_indication, table_number, record_number,
       contra_bank_number, contra_branch_number, contra_account_number, contra_account_type_code,
       marketing_offer_context, comment_existence_switch, field_desc_display_switch,
       bank_number, branch_number, account_number)
     VALUES ($1::date, $1::date, 1, 1, 'e2e', 0, 1, 0, $1::date, $1::date,
       10, 2, $2, 0, 0, 'REGULAR', 0, 1, 0, 1, '', 0, 0, 0, 0, 0, 0,
       B'0', B'0', B'0', 12, 600, 1)
     RETURNING id`,
    [date, balance],
  );
  await client.query(
    'ALTER TABLE accounter_schema.poalim_ils_account_transactions ENABLE TRIGGER USER',
  );
  const { rows: rawRows } = await client.query<{ id: string }>(
    'INSERT INTO accounter_schema.transactions_raw_list (poalim_ils_id) VALUES ($1) RETURNING id',
    [bankRows[0]!.id],
  );
  await client.query(
    `UPDATE accounter_schema.transactions SET source_id = $1
     WHERE charge_id = (SELECT id FROM accounter_schema.charges WHERE user_description = $2)`,
    [rawRows[0]!.id, description],
  );
}

async function seedGroup(
  client: pg.Client,
  ownerId: string,
  accountId: string,
  tagIds: Map<string, string>,
  group: ChargeGroup,
): Promise<void> {
  const counterpartyId = await insertBusiness(client, ownerId, group.counterparty);
  let tagId: string | undefined;
  if (group.tag) {
    tagId = randomUUID();
    await client.query(
      'INSERT INTO accounter_schema.tags (id, name, owner_id) VALUES ($1, $2, $3)',
      [tagId, group.tag.name, ownerId],
    );
    tagIds.set(group.tag.name, tagId);
  }
  if (group.suggestedTag) {
    const suggestedTagId = randomUUID();
    await client.query(
      'INSERT INTO accounter_schema.tags (id, name, owner_id) VALUES ($1, $2, $3)',
      [suggestedTagId, group.suggestedTag, ownerId],
    );
    await client.query(
      'UPDATE accounter_schema.businesses SET suggestion_data = $1 WHERE id = $2',
      [JSON.stringify({ tags: [suggestedTagId] }), counterpartyId],
    );
  }

  const chargeIds = new Map<string, string>();
  const documentIds = new Map<string, string>();

  for (const [index, description] of group.descriptions.entries()) {
    const chargeId = randomUUID();
    chargeIds.set(description, chargeId);
    await client.query(
      `INSERT INTO accounter_schema.charges (id, owner_id, user_description)
       VALUES ($1, $2, $3)`,
      [chargeId, ownerId, description],
    );

    // Every transaction needs a raw-list row; an etherscan id is the one source with no trigger.
    const originKey = randomUUID();
    const {
      rows: [raw],
    } = await client.query<{ id: string }>(
      'INSERT INTO accounter_schema.transactions_raw_list (etherscan_id) VALUES ($1) RETURNING id',
      [originKey],
    );
    const date = addDays(group.firstDate, index);
    await client.query(
      `INSERT INTO accounter_schema.transactions (
         id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
         currency, event_date, debit_date, amount, current_balance, business_id, currency_rate,
         owner_id
       )
       VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', $7, $7, $8, 0, $9, 1, $10)`,
      [
        randomUUID(),
        accountId,
        chargeId,
        raw!.id,
        `e2e-${chargeId.slice(0, 8)}`,
        originKey,
        date,
        // Distinct amounts, so a row is recognisable in a screenshot too.
        (-(index + 1) * 10).toFixed(2),
        counterpartyId,
        ownerId,
      ],
    );

    if (group.withDocument?.includes(description)) {
      const documentId = randomUUID();
      documentIds.set(description, documentId);
      await client.query(
        `INSERT INTO accounter_schema.documents (
           id, owner_id, charge_id, type, serial_number, date, total_amount, currency_code
         )
         VALUES ($1, $2, $3, 'INVOICE', $4, $5, $6, 'ILS')`,
        [documentId, ownerId, chargeId, String(1000 + index), date, (index + 1) * 10],
      );
    }

    if (tagId && group.tag && (index + 1) % group.tag.every === 0) {
      await client.query(
        'INSERT INTO accounter_schema.charge_tags (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)',
        [chargeId, tagId, ownerId],
      );
    }
  }

  for (const discussion of group.discussions ?? []) {
    const chargeId = chargeIds.get(discussion.charge)!;
    const documentId = documentIds.get(discussion.charge);
    if (discussion.on === 'document' && !documentId) {
      throw new Error(`"${discussion.charge}" has no document to hold a discussion`);
    }
    // The item columns: exactly one is set. A resolved issue records who resolved it, and when.
    const {
      rows: [row],
    } = await client.query<{ id: string }>(
      `INSERT INTO accounter_schema.discussions (
         owner_id, charge_id, document_id, kind, started_by, resolved_at, resolved_by,
         resolved_by_name
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        ownerId,
        discussion.on === 'charge' ? chargeId : null,
        discussion.on === 'document' ? documentId : null,
        discussion.kind,
        E2E_USER_ID,
        discussion.resolved ? new Date().toISOString() : null,
        discussion.resolved ? E2E_USER_ID : null,
        discussion.resolved ? 'E2E User' : null,
      ],
    );
    await client.query(
      `INSERT INTO accounter_schema.discussion_messages (
         owner_id, discussion_id, author_id, author_name, content
       )
       VALUES ($1, $2, $3, 'E2E User', $4)`,
      [ownerId, row!.id, E2E_USER_ID, discussion.text],
    );
  }

  for (const description of group.empty ?? []) {
    await client.query(
      `INSERT INTO accounter_schema.charges (id, owner_id, user_description)
       VALUES ($1, $2, $3)`,
      [randomUUID(), ownerId, description],
    );
  }
}

/** A member who can sign in by a link sent to their address, as if they had done it before. */
async function insertMember(client: pg.Client, ownerId: string, email: string): Promise<void> {
  const {
    rows: [account],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.user_accounts (email, opened_at) VALUES ($1, NOW())
     RETURNING id`,
    [email],
  );
  await client.query(
    `INSERT INTO accounter_schema.user_identities
       (user_id, provider, subject, email, email_confirmed)
     VALUES ($1, 'EMAIL', $2, $2, TRUE)`,
    [account!.id, email],
  );
  await client.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'business_owner')`,
    [account!.id, ownerId],
  );
}

/** Adds the worker, and gives their id as a business of the books. */
async function seedWorker(client: pg.Client, ownerId: string): Promise<string> {
  const { firstName, lastName, startDate } = WORKER;
  const id = await insertBusiness(client, ownerId, `${firstName} ${lastName}`);
  await client.query(
    `INSERT INTO accounter_schema.employees (
       business_id, owner_id, employer, first_name, last_name, start_work_date
     )
     VALUES ($1, $2, $2, $3, $4, $5)`,
    [id, ownerId, firstName, lastName, startDate],
  );
  return id;
}

/** `TRIP`, with the exchange rates of its days: the ceilings of a trip are in dollars. */
async function seedTrip(client: pg.Client, ownerId: string, workerId: string): Promise<void> {
  const {
    rows: [trip],
  } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.business_trips (name, destination, destination_city, owner_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [TRIP.name, TRIP.countryCode, TRIP.city, ownerId],
  );
  await client.query(
    `INSERT INTO accounter_schema.business_trips_attendees (
       business_trip_id, attendee_business_id, arrival, departure, owner_id
     )
     VALUES ($1, $2, $3, $4, $5)`,
    [trip!.id, workerId, TRIP.arrival, TRIP.departure, ownerId],
  );
  for (let date = TRIP.arrival; date <= TRIP.departure; date = addDays(date, 1)) {
    await client.query(
      `INSERT INTO accounter_schema.exchange_rates (exchange_date, usd) VALUES ($1, $2)`,
      [date, TRIP.usdRate],
    );
  }
}

/**
 * The invented books the financial statements are computed from: the accounts of
 * `STATEMENT_ACCOUNTS`, each a tax category with a sort code, and the ledger records of
 * `STATEMENTS.ledger`, all under one charge with no transaction.
 */
async function seedStatementBooks(client: pg.Client, ownerId: string): Promise<void> {
  for (const { id, name, sortCode } of Object.values(STATEMENT_ACCOUNTS)) {
    await client.query(
      `INSERT INTO accounter_schema.sort_codes (key, name, owner_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [sortCode, `E2E sort code ${sortCode}`, ownerId],
    );
    await client.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, sort_code)
       VALUES ($1, $2, 'tax_category', $3, $4)`,
      [id, name, ownerId, sortCode],
    );
    await client.query(
      'INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)',
      [id, ownerId],
    );
  }

  const chargeId = randomUUID();
  await client.query(
    `INSERT INTO accounter_schema.charges (id, owner_id, user_description)
     VALUES ($1, $2, $3)`,
    [chargeId, ownerId, STATEMENTS.booksCharge],
  );
  for (const { date, debit, credit, amount } of STATEMENTS.ledger) {
    await client.query(
      `INSERT INTO accounter_schema.ledger_records (
         owner_id, charge_id, currency, invoice_date, value_date, description,
         debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1
       )
       VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $7, $6, $7)`,
      [
        ownerId,
        chargeId,
        date,
        STATEMENTS.booksCharge,
        STATEMENT_ACCOUNTS[debit].id,
        STATEMENT_ACCOUNTS[credit].id,
        amount.toFixed(2),
      ],
    );
  }
}

/**
 * The two dynamic report templates the financial statements are built from, named as the working
 * templates (annual audit step 5) of the two years the tests read.
 */
async function seedStatementTemplates(client: pg.Client, ownerId: string): Promise<void> {
  const { year, documentYear, balanceSheet, profitAndLoss } = STATEMENTS;
  for (const { name, nodes } of [balanceSheet, profitAndLoss]) {
    await client.query(
      `INSERT INTO accounter_schema.dynamic_report_templates (name, owner_id, template)
       VALUES ($1, $2, $3)`,
      [name, ownerId, JSON.stringify(nodes)],
    );
  }
  for (const auditYear of [year, documentYear]) {
    await client.query(
      `INSERT INTO accounter_schema.annual_audit_step_status (
         owner_id, year, step_id, status, evidence_json
       )
       VALUES ($1, $2, '5', 'IN_PROGRESS', $3)`,
      [
        ownerId,
        auditYear,
        JSON.stringify({
          balanceSheetTemplateName: balanceSheet.name,
          profitAndLossTemplateName: profitAndLoss.name,
        }),
      ],
    );
  }
}

/**
 * The books of `TAX_DOCUMENT`: the corporate tax rate, its two accounts, and a year of ledger
 * records on them, on the statements' bank account and on the admin context's fines and untaxable
 * gifts tax categories, under the statements' charge. Run after `seedStatementBooks`.
 */
async function seedTaxDocumentBooks(client: pg.Client, ownerId: string): Promise<void> {
  await client.query(
    `INSERT INTO accounter_schema.corporate_tax_variables (corporate_id, date, tax_rate, owner_id)
     VALUES ($1, '2020-01-01', $2, $1)`,
    [ownerId, TAX_DOCUMENT.taxRate],
  );
  const { rows: contexts } = await client.query<{ fines: string; gifts: string }>(
    `SELECT fine_tax_category_id AS fines, untaxable_gifts_tax_category_id AS gifts
     FROM accounter_schema.businesses_admin WHERE id = $1`,
    [ownerId],
  );
  const { rows: charges } = await client.query<{ id: string }>(
    'SELECT id FROM accounter_schema.charges WHERE owner_id = $1 AND user_description = $2',
    [ownerId, STATEMENTS.booksCharge],
  );
  for (const { id, name, sortCode } of Object.values(TAX_DOCUMENT.accounts)) {
    await client.query(
      `INSERT INTO accounter_schema.sort_codes (key, name, owner_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [sortCode, `E2E sort code ${sortCode}`, ownerId],
    );
    await client.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, sort_code)
       VALUES ($1, $2, 'tax_category', $3, $4)`,
      [id, name, ownerId, sortCode],
    );
    await client.query(
      'INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)',
      [id, ownerId],
    );
  }
  // The admin context's fines and gifts accounts have no sort code of their own: as general
  // expenses (940) they are in the profit the tax report starts from.
  await client.query(
    `INSERT INTO accounter_schema.sort_codes (key, name, owner_id) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [TAX_DOCUMENT.adjustedSortCode, `E2E sort code ${TAX_DOCUMENT.adjustedSortCode}`, ownerId],
  );
  await client.query(
    'UPDATE accounter_schema.financial_entities SET sort_code = $1 WHERE id = ANY($2) AND sort_code IS NULL',
    [TAX_DOCUMENT.adjustedSortCode, [contexts[0]!.fines, contexts[0]!.gifts]],
  );
  const accounts: Record<string, string> = {
    bank: STATEMENT_ACCOUNTS.bank.id,
    taxRevenues: TAX_DOCUMENT.accounts.taxRevenues.id,
    taxExpenses: TAX_DOCUMENT.accounts.taxExpenses.id,
    fines: contexts[0]!.fines,
    gifts: contexts[0]!.gifts,
  };
  for (const { date, debit, credit, amount } of TAX_DOCUMENT.ledger) {
    await client.query(
      `INSERT INTO accounter_schema.ledger_records (
         owner_id, charge_id, currency, invoice_date, value_date, description,
         debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1
       )
       VALUES ($1, $2, 'ILS', $3, $3, 'Tax document books', $4, $6, $5, $6)`,
      [ownerId, charges[0]!.id, date, accounts[debit], accounts[credit], amount.toFixed(2)],
    );
  }
}

async function seed(): Promise<void> {
  const client = new pg.Client(e2eDatabase);
  await client.connect();
  try {
    await client.query('BEGIN');
    await seedCountries(client as unknown as pg.PoolClient);
    // Also creates the admin business row (memberships reference it), with its registration
    // date. That date and the VAT number are what the app shell reads about the admin business;
    // without them every page opens with error toasts.
    const { adminEntityId: ownerId } = await seedAdminCore(client, {
      registrationDate: '2020-01-01',
    });
    await client.query(
      `UPDATE accounter_schema.businesses SET vat_number = '515000000' WHERE id = $1`,
      [ownerId],
    );

    await client.query(`INSERT INTO accounter_schema.user_accounts (id) VALUES ($1)`, [
      E2E_USER_ID,
    ]);
    await client.query(
      `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [E2E_USER_ID, ownerId],
    );
    for (const email of Object.values(MEMBERS)) {
      await insertMember(client, ownerId, email);
    }

    const accountId = randomUUID();
    await client.query(
      `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner_id)
       VALUES ($1, 'e2e-bank', 'BANK_ACCOUNT', $2)`,
      [accountId, ownerId],
    );
    await client.query(
      `INSERT INTO accounter_schema.financial_bank_accounts (id, bank_number, branch_number, owner_id)
       VALUES ($1, 12, 600, $2)`,
      [accountId, ownerId],
    );

    const tagIds = new Map<string, string>();
    for (const group of CHARGE_GROUPS) {
      await seedGroup(client, ownerId, accountId, tagIds, group);
    }
    await seedBankBalance(client, TAGGABLE.descriptions[0], TAGGABLE.firstDate, 5000);
    await seedTrip(client, ownerId, await seedWorker(client, ownerId));
    await seedStatementBooks(client, ownerId);
    await seedStatementTemplates(client, ownerId);
    await seedTaxDocumentBooks(client, ownerId);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  assertE2eDatabase();
  const started = Date.now();
  await recreateDatabase();
  await migrate();
  await seed();
  const charges = CHARGE_GROUPS.reduce(
    (sum, group) => sum + group.descriptions.length + (group.empty?.length ?? 0),
    0,
  );
  console.log(
    `[e2e] Seeded ${e2eDatabase.database} with ${charges} charges in ${Date.now() - started} ms`,
  );
}

main().catch(error => {
  console.error('[e2e] Seeding failed:', error);
  process.exit(1);
});
