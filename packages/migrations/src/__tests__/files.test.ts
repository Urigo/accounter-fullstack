import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import migration, { listFiles } from '../actions/2027-01-01T20-00-00.files.js';
import ownStorage from '../actions/2027-01-01T22-00-00.files-own-storage.js';
import movedFrom from '../actions/2027-01-02T08-00-00.files-moved-from.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';
import { dropRole, giveSchemaToRole, runMigrationAs } from './helpers/owner-role.js';

const suffix = Date.now();
const TEST_DB_NAME = `accounter_migration_test_files_${suffix}`;
const OWNER_ROLE = `accounter_files_owner_${suffix}`;

const OWNER_A = '00000000-0000-4000-8000-000000000001';
const OWNER_B = '00000000-0000-4000-8000-000000000002';
const EXPENSE_TYPE = '00000000-0000-4000-8000-000000000003';

const AT_CLOUDINARY = 'https://res.cloudinary.com/example/image/upload/v1700000000';
const NOT_ENCRYPTED = AT_CLOUDINARY.replace('https:', 'http:');
const LONG_AGO = '2024-03-04T05:06:07.000Z';

/** The documents as the version before this one left them, by what is special about each. */
const DOCUMENTS = {
  uploaded: [OWNER_A, `${AT_CLOUDINARY}/invoice.pdf`, `${AT_CLOUDINARY}/invoice.jpg`],
  withoutEncryption: [OWNER_A, `${NOT_ENCRYPTED}/older.png`, `${NOT_ENCRYPTED}/older.jpg`],
  sameFileAgain: [OWNER_A, `${NOT_ENCRYPTED}/invoice.pdf`, `${NOT_ENCRYPTED}/invoice.jpg`],
  sameFileElsewhere: [OWNER_B, `${AT_CLOUDINARY}/invoice.pdf`, `${AT_CLOUDINARY}/invoice.jpg`],
  issued: [OWNER_A, 'https://invoicing.example/documents/1', `${AT_CLOUDINARY}/issued.jpg`],
  pictureOnly: [OWNER_A, null, `${AT_CLOUDINARY}/scan.jpg`],
  importedLongAgo: [
    OWNER_A,
    'https://www.greeninvoice.co.il/api/v1/documents/download?d=1',
    `${AT_CLOUDINARY}/imported.jpg`,
  ],
  typedLink: [OWNER_A, 'https://drive.example/file/1', `${AT_CLOUDINARY}/replaced.jpg`],
  typedLinkOnly: [OWNER_A, 'https://drive.example/file/2', null],
  spreadsheet: [OWNER_A, 'https://res.cloudinary.com/example/raw/upload/v17/table.xlsx', null],
  inCapitals: [OWNER_A, 'HTTP://RES.CLOUDINARY.COM/example/image/upload/v17/a.PDF?x=1', null],
  turned: [OWNER_A, 'https://res.cloudinary.com/example/image/upload/a_90/v17/photo.png', null],
  inOwnFolder: [OWNER_A, `${AT_CLOUDINARY}/${OWNER_A}/agent-uploads/a.pdf`, null],
  inFolderOfAnother: [OWNER_A, `${AT_CLOUDINARY}/${OWNER_B}/a.pdf`, `${AT_CLOUDINARY}/${OWNER_B}/a.jpg`],
  lookalike: [OWNER_A, 'https://res.cloudinary.com.example.org/a/image/upload/b.pdf', null],
  drawing: [OWNER_A, 'data:image/svg+xml;base64,PHN2Zy8+', 'data:image/svg+xml;base64,PHN2Zy8+'],
  withoutFile: [OWNER_A, null, null],
} as const satisfies Record<string, readonly [string, string | null, string | null]>;
type DocumentName = keyof typeof DOCUMENTS;

const RECEIPTS = {
  ofABookedExpense: `${AT_CLOUDINARY}/invoice.pdf`,
  ofADraft: `${NOT_ENCRYPTED}/taxi.heic`,
  none: null,
} as const;

const fileSchema = z.object({
  name: z.string(),
  file_id: z.string().nullable(),
  storage: z.string().nullable(),
  storage_key: z.string().nullable(),
  owner_id: z.string().nullable(),
  created_at: z.number().nullable(),
});

describe('the list of files', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the files migration suite');
    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });
    const previous = MIGRATIONS[MIGRATIONS.findIndex(({ name }) => name === migration.name) - 1]!;
    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: previous.name });

    await testPool.transaction(async connection => {
      // Only the files matter here: the rows name no other records that would have to exist.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id)
        VALUES (${OWNER_A}, ${OWNER_A}), (${OWNER_B}, ${OWNER_B})
      `);
      for (const [name, [owner, file, image]] of Object.entries(DOCUMENTS)) {
        await connection.query(sql.unsafe`
          WITH document AS (
            INSERT INTO accounter_schema.documents (owner_id, file_url, image_url, remarks, created_at)
            VALUES (${owner}, ${file}, ${image}, ${name}, ${LONG_AGO})
            RETURNING id, owner_id, remarks
          )
          INSERT INTO accounter_schema.documents_issued (id, external_id, owner_id)
          SELECT id, 'external', owner_id FROM document WHERE remarks = 'issued'
        `);
      }
      for (const [name, receipt] of Object.entries(RECEIPTS)) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.employee_expenses
            (owner_id, employee_id, type_id, date, amount, currency, merchant, receipt_file_url,
              created_at, updated_at)
          VALUES (${OWNER_A}, ${OWNER_A}, ${EXPENSE_TYPE}, '2024-03-04', 50, 'ILS', ${name}, ${receipt},
            ${LONG_AGO}, ${LONG_AGO})
        `);
      }
    });

    await giveSchemaToRole(testPool, OWNER_ROLE);
    await runMigrationAs(testPool, OWNER_ROLE, migration);
  }, 180_000);

  afterAll(async () => {
    await testPool?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    if (rootPool) {
      await dropRole(rootPool, OWNER_ROLE);
      await rootPool.end();
    }
  });

  async function filesOfDocuments() {
    const rows = await testPool.any(sql.type(fileSchema)`
      SELECT d.remarks AS name, d.file_id, f.storage, f.storage_key, f.owner_id,
        EXTRACT(EPOCH FROM f.created_at)::float8 AS created_at
      FROM accounter_schema.documents d
      LEFT JOIN accounter_schema.files f ON f.id = d.file_id
    `);
    return new Map(rows.map(row => [row.name as DocumentName, row]));
  }

  async function filesOfReceipts() {
    const rows = await testPool.any(sql.type(fileSchema)`
      SELECT e.merchant AS name, e.receipt_file_id AS file_id, f.storage, f.storage_key, f.owner_id,
        EXTRACT(EPOCH FROM e.updated_at)::float8 AS created_at
      FROM accounter_schema.employee_expenses e
      LEFT JOIN accounter_schema.files f ON f.id = e.receipt_file_id
    `);
    return new Map(rows.map(row => [row.name as keyof typeof RECEIPTS, row]));
  }

  it('lists the file of every document that has one at Cloudinary, by its encrypted address', async () => {
    const files = await filesOfDocuments();
    expect(files.get('uploaded')).toMatchObject({
      storage: 'CLOUDINARY',
      storage_key: `${AT_CLOUDINARY}/invoice.pdf`,
      owner_id: OWNER_A,
      created_at: Date.parse(LONG_AGO) / 1000,
    });
    expect(files.get('withoutEncryption')?.storage_key).toBe(`${AT_CLOUDINARY}/older.png`);
    expect(files.get('pictureOnly')?.storage_key).toBe(`${AT_CLOUDINARY}/scan.jpg`);
  });

  it('takes our own copy of an issued document, not the picture of it', async () => {
    const files = await filesOfDocuments();
    expect(files.get('issued')?.storage_key).toBe(`${AT_CLOUDINARY}/issued.pdf`);
    expect(files.get('importedLongAgo')?.storage_key).toBe(`${AT_CLOUDINARY}/imported.pdf`);
  });

  it('lists what we have of a document that shows a link', async () => {
    const files = await filesOfDocuments();
    expect(files.get('typedLink')?.storage_key).toBe(`${AT_CLOUDINARY}/replaced.jpg`);
  });

  it('lists a file of any kind, however its address is written', async () => {
    const files = await filesOfDocuments();
    for (const name of ['spreadsheet', 'turned', 'inOwnFolder'] as const) {
      expect(files.get(name)?.storage_key, name).toBe(DOCUMENTS[name][1]);
    }
    expect(files.get('inCapitals')?.storage_key).toBe(
      'https://RES.CLOUDINARY.COM/example/image/upload/v17/a.PDF?x=1',
    );
  });

  it('does not make the file of another business one of its own', async () => {
    const files = await filesOfDocuments();
    expect(files.get('inFolderOfAnother')).toMatchObject({ file_id: null });
  });

  it('lists a file once for each business that has it', async () => {
    const files = await filesOfDocuments();
    expect(files.get('sameFileAgain')?.file_id).toBe(files.get('uploaded')?.file_id);
    expect(files.get('sameFileElsewhere')).toMatchObject({
      storage_key: `${AT_CLOUDINARY}/invoice.pdf`,
      owner_id: OWNER_B,
    });
    expect(files.get('sameFileElsewhere')?.file_id).not.toBe(files.get('uploaded')?.file_id);
  });

  it('leaves a document without a file when Accounter does not keep what it shows', async () => {
    const files = await filesOfDocuments();
    for (const name of ['typedLinkOnly', 'lookalike', 'drawing', 'withoutFile'] as const) {
      expect(files.get(name), name).toMatchObject({ file_id: null });
    }
  });

  it('lists the receipts of expenses, and does not say that an expense was changed', async () => {
    const [documents, receipts] = [await filesOfDocuments(), await filesOfReceipts()];
    expect(receipts.get('ofABookedExpense')?.file_id).toBe(documents.get('uploaded')?.file_id);
    expect(receipts.get('ofADraft')?.storage_key).toBe(`${AT_CLOUDINARY}/taxi.heic`);
    expect(receipts.get('none')?.file_id).toBeNull();
    for (const { created_at: updatedAt } of receipts.values()) {
      expect(updatedAt).toBe(Date.parse(LONG_AGO) / 1000);
    }
  });

  it('keeps the recorded addresses, which the version before reads', async () => {
    const rows = await testPool.any(
      sql.type(
        z.object({
          name: z.string(),
          file_url: z.string().nullable(),
          image_url: z.string().nullable(),
        }),
      )`SELECT remarks AS name, file_url, image_url FROM accounter_schema.documents`,
    );
    for (const { name, file_url, image_url } of rows) {
      const [, file, image] = DOCUMENTS[name as DocumentName];
      expect([file_url, image_url], name).toEqual([file, image]);
    }
  });

  async function expectRulesAsBefore() {
    const forced = await testPool.anyFirst(sql.type(z.object({ relforcerowsecurity: z.boolean() }))`
      SELECT relforcerowsecurity FROM pg_class
      WHERE relnamespace = 'accounter_schema'::REGNAMESPACE
        AND relname IN ('files', 'documents', 'documents_issued', 'employee_expenses')
    `);
    expect(forced).toEqual([true, true, true, true]);
    const enabled = await testPool.oneFirst(sql.type(z.object({ tgenabled: z.string() }))`
      SELECT tgenabled::text FROM pg_trigger
      WHERE tgrelid = 'accounter_schema.employee_expenses'::REGCLASS AND tgname = 'set_updated_at'
    `);
    expect(enabled).toBe('O');
  }

  it('leaves the row rules and the trigger of the changed tables as they were', expectRulesAsBefore);

  describe('for a server that is subject to the row rules', () => {
    async function asServerOf(business: string, statement: ReturnType<typeof sql.unsafe>) {
      return testPool.transaction(async connection => {
        await connection.query(
          sql.unsafe`SELECT set_config('app.current_business_id', ${business}, true),
            set_config('app.current_business_scope', ${`{${business}}`}, true)`,
        );
        await connection.query(sql.unsafe`SET LOCAL ROLE ${sql.identifier([OWNER_ROLE])}`);
        return connection.query(statement);
      });
    }

    it('shows a business only its own files', async () => {
      const all = await asServerOf(
        OWNER_B,
        sql.unsafe`SELECT owner_id FROM accounter_schema.files`,
      );
      expect(all.rows).toEqual([{ owner_id: OWNER_B }]);
    });

    it('still takes a document from the version before, which names no file', async () => {
      const added = await asServerOf(
        OWNER_A,
        sql.unsafe`
          INSERT INTO accounter_schema.documents (owner_id, file_url, image_url)
          VALUES (${OWNER_A}, ${`${AT_CLOUDINARY}/b.pdf`}, ${`${AT_CLOUDINARY}/b.jpg`})
          RETURNING file_id`,
      );
      expect(added.rows).toEqual([{ file_id: null }]);
    });

    it('forgets the former receipt when the version before replaces it', async () => {
      const receipts = await filesOfReceipts();
      const [former, other] = [receipts.get('ofADraft')!, receipts.get('ofABookedExpense')!];
      const update = async (assignments: ReturnType<typeof sql.unsafe>) => {
        const { rows } = await asServerOf(
          OWNER_A,
          sql.unsafe`
            UPDATE accounter_schema.employee_expenses SET ${assignments}
            WHERE merchant = 'ofADraft' RETURNING receipt_file_id`,
        );
        return rows;
      };
      // It writes the address each time, also when it stays the same.
      expect(
        await update(sql.unsafe`amount = 60, receipt_file_url = COALESCE(NULL, receipt_file_url)`),
      ).toEqual([{ receipt_file_id: former.file_id }]);
      // This version says which file it is.
      expect(
        await update(
          sql.unsafe`receipt_file_url = ${other.storage_key}, receipt_file_id = ${other.file_id}`,
        ),
      ).toEqual([{ receipt_file_id: other.file_id }]);
      expect(await update(sql.unsafe`receipt_file_url = ${`${AT_CLOUDINARY}/new.jpg`}`)).toEqual([
        { receipt_file_id: null },
      ]);
    });

    it('deletes no file, not even for its own business', async () => {
      const deleted = await asServerOf(OWNER_B, sql.unsafe`DELETE FROM accounter_schema.files`);
      expect(deleted.rowCount).toBe(0);
      await asServerOf(OWNER_B, sql.unsafe`DELETE FROM accounter_schema.documents`);
      const left = await asServerOf(OWNER_B, sql.unsafe`SELECT 1 FROM accounter_schema.files`);
      expect(left.rowCount).toBe(1);
    });

    it('gives no document the file of another business', async () => {
      const files = await filesOfDocuments();
      await expect(
        asServerOf(
          OWNER_B,
          sql.unsafe`
            INSERT INTO accounter_schema.documents (owner_id, file_id)
            VALUES (${OWNER_B}, ${files.get('uploaded')!.file_id})`,
        ),
      ).rejects.toThrow();
    });
  });

  describe('once Accounter keeps files itself', () => {
    const ADDED = '2027-01-01T21:00:00.000Z';
    const own = (owner: string, key: string) =>
      testPool.oneFirst(sql.type(z.object({ id: z.string() }))`
        INSERT INTO accounter_schema.files (owner_id, storage, storage_key)
        VALUES (${owner}, 'OWN', ${key})
        RETURNING id
      `);
    let filesBefore: Awaited<ReturnType<typeof filesOfDocuments>>;
    let receiptsBefore: Awaited<ReturnType<typeof filesOfReceipts>>;

    beforeAll(async () => {
      await expect(own(OWNER_A, 'a/1')).rejects.toThrow();
      filesBefore = await filesOfDocuments();
      await testPool.transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
        // What the version without the list did while the version with it was being released.
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.documents (owner_id, file_url, image_url, remarks, created_at)
          VALUES
            (${OWNER_A}, ${`${AT_CLOUDINARY}/late.pdf`}, ${`${AT_CLOUDINARY}/late.jpg`}, 'late', ${ADDED}),
            (${OWNER_A}, ${`${AT_CLOUDINARY}/invoice.pdf`}, NULL, 'lateAgain', ${ADDED})
        `);
      });
      // With its triggers, as the expense forgets the former receipt by one of them.
      await testPool.query(sql.unsafe`
        UPDATE accounter_schema.employee_expenses
        SET receipt_file_url = ${`${AT_CLOUDINARY}/better-photo.jpg`}
        WHERE merchant = 'ofADraft'
      `);
      receiptsBefore = await filesOfReceipts();
      await runMigrationAs(testPool, OWNER_ROLE, ownStorage);
    }, 60_000);

    it('takes files that are in its own storage, and no others', async () => {
      const id = await own(OWNER_A, 'a/1');
      expect(id).toBeTruthy();
      await expect(
        testPool.query(sql.unsafe`
          INSERT INTO accounter_schema.files (owner_id, storage, storage_key)
          VALUES (${OWNER_A}, 'ELSEWHERE', 'a/2')
        `),
      ).rejects.toMatchObject({ constraint: 'files_storage_check' });
    });

    it('lists what was added without the list, and leaves the rest as it is', async () => {
      const files = await filesOfDocuments();
      expect(files.get('late' as DocumentName)).toMatchObject({
        storage: 'CLOUDINARY',
        storage_key: `${AT_CLOUDINARY}/late.pdf`,
        owner_id: OWNER_A,
        created_at: Date.parse(ADDED) / 1000,
      });
      const first = files.get('uploaded')?.file_id;
      expect(files.get('lateAgain' as DocumentName)?.file_id).toBe(first);
      for (const name of Object.keys(DOCUMENTS) as DocumentName[]) {
        // A test above deletes the documents of the other business.
        if (DOCUMENTS[name][0] === OWNER_A) {
          expect(files.get(name), name).toEqual(filesBefore.get(name));
        }
      }
    });

    it('names the receipt that replaced another, and does not say that the expense was changed', async () => {
      const receipts = await filesOfReceipts();
      expect(receipts.get('ofADraft')?.storage_key).toBe(`${AT_CLOUDINARY}/better-photo.jpg`);
      expect(receipts.get('ofABookedExpense')?.storage_key).toBe(`${AT_CLOUDINARY}/invoice.pdf`);
      for (const [name, { created_at: updatedAt }] of receipts) {
        expect(updatedAt, name).toBe(receiptsBefore.get(name)?.created_at);
      }
    });

    it('leaves the row rules and the trigger as they were too', expectRulesAsBefore);
  });

  describe('once files move there from Cloudinary', () => {
    beforeAll(() => runMigrationAs(testPool, OWNER_ROLE, movedFrom), 60_000);

    const allFiles = () =>
      testPool.any(sql.type(
        z.object({ id: z.string(), storage: z.string(), moved_from: z.string().nullable() }),
      )`SELECT id, storage, moved_from FROM accounter_schema.files ORDER BY id`);
    const move = (id: string) =>
      testPool.query(sql.unsafe`
        UPDATE accounter_schema.files
        SET storage = 'OWN', storage_key = 'a/' || id, moved_from = storage_key
        WHERE id = ${id}
      `);
    /** Runs what the comment of the migration says, word for word. */
    async function leadBack() {
      await testPool.transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL ROLE ${sql.identifier([OWNER_ROLE])}`);
        await connection.query(sql.unsafe`
          ALTER TABLE accounter_schema.files NO FORCE ROW LEVEL SECURITY;
        `);
        await connection.query(sql.unsafe`
          UPDATE accounter_schema.files file
            SET storage = 'CLOUDINARY', storage_key = moved_from, moved_from = NULL
            WHERE moved_from IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM accounter_schema.files there
                WHERE there.owner_id = file.owner_id
                  AND there.storage = 'CLOUDINARY' AND there.storage_key = file.moved_from
              )
              AND NOT EXISTS (
                SELECT 1 FROM accounter_schema.files twin
                WHERE twin.owner_id = file.owner_id
                  AND twin.moved_from = file.moved_from AND twin.id < file.id
              );
        `);
        await connection.query(sql.unsafe`
          ALTER TABLE accounter_schema.files FORCE ROW LEVEL SECURITY;
        `);
      });
    }

    it('knows where each of them was, and they can be led back as the migration says', async () => {
      const [documents, receipts] = [await filesOfDocuments(), await filesOfReceipts()];
      const ids = [documents.get('uploaded')!.file_id!, receipts.get('ofADraft')!.file_id!];
      for (const id of ids) {
        await move(id);
      }
      const moved = { file_id: ids[0], storage: 'OWN', storage_key: `a/${ids[0]}` };
      expect((await filesOfDocuments()).get('uploaded')).toMatchObject(moved);

      // Their addresses are still recorded. That does not put them on the list again.
      const list = await allFiles();
      await testPool.transaction(listFiles);
      expect(await allFiles()).toEqual(list);
      expect((await filesOfReceipts()).get('ofADraft')).toMatchObject({ storage: 'OWN' });

      await leadBack();
      expect(await filesOfDocuments()).toEqual(documents);
      expect(await filesOfReceipts()).toEqual(receipts);
      await expectRulesAsBefore();
    });

    it('leads a file back once that is on the list twice', async () => {
      const again = (address: string) =>
        testPool.oneFirst(sql.type(z.object({ id: z.string() }))`
          INSERT INTO accounter_schema.files (owner_id, storage, storage_key)
          VALUES (${OWNER_A}, 'CLOUDINARY', ${address})
          RETURNING id
        `);
      const files = await filesOfDocuments();
      const [both, one] = [files.get('uploaded')!, files.get('pictureOnly')!];
      await move(both.file_id!);
      const secondOfBoth = await again(both.storage_key!);
      await move(secondOfBoth);
      await move(one.file_id!);
      const secondOfOne = await again(one.storage_key!);

      await leadBack();
      const list = new Map((await allFiles()).map(file => [file.id, file]));
      expect(list.get(both.file_id!)).toMatchObject({ storage: 'CLOUDINARY', moved_from: null });
      expect(list.get(secondOfBoth)).toMatchObject({
        storage: 'OWN',
        moved_from: both.storage_key,
      });
      expect(list.get(one.file_id!)).toMatchObject({ storage: 'OWN', moved_from: one.storage_key });
      expect(list.get(secondOfOne)).toMatchObject({ storage: 'CLOUDINARY', moved_from: null });
    });

    it('knows no former place of a file that has not moved', async () => {
      await expect(
        testPool.query(sql.unsafe`
          UPDATE accounter_schema.files SET moved_from = storage_key WHERE storage = 'CLOUDINARY'
        `),
      ).rejects.toMatchObject({ constraint: 'files_moved_from_check' });
    });
  });
});
