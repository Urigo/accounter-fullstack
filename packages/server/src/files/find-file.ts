import type { PoolClient } from 'pg';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { isEmployeeRole } from '../shared/helpers/limited-roles.js';
import { roleForReading } from '../shared/helpers/read-only-role.js';
import type { BusinessMembership } from '../shared/types/auth.js';

export type KeptFile = {
  id: string;
  ownerId: string;
  storage: 'CLOUDINARY' | 'OWN';
  /** Where the storage has it. */
  storageKey: string;
  /** Where Cloudinary had it, when it was moved from there. */
  movedFrom: string | null;
  name: string | null;
  /** Null for a file from before the list of files: then the storage knows. */
  contentType: string | null;
};

/** Whose files somebody may open. */
export type FileAccess = {
  userId: string;
  /** Businesses whose books they read, with every file in them. */
  books: string[];
  /** Businesses they only work for: there, the receipts of their own expenses and of their team. */
  employers: string[];
};

/** Roles that read all of a business's books. Any other, such as the key of a program, opens no file. */
const BOOK_ROLES: ReadonlySet<string> = new Set(['business_owner', 'accountant']);

export function fileAccessOf(
  userId: string,
  memberships: readonly BusinessMembership[] = [],
): FileAccess {
  const where = (may: (roleId: string) => boolean) =>
    memberships.filter(({ roleId }) => may(roleId)).map(({ businessId }) => businessId);
  return {
    userId,
    books: where(roleId => BOOK_ROLES.has(roleForReading(roleId))),
    employers: where(isEmployeeRole),
  };
}

/** The file with this id, for somebody who may open it. Null for any other, and when there is none. */
export async function findFile(
  db: DBProvider,
  fileId: string,
  { userId, books, employers }: FileAccess,
): Promise<KeptFile | null> {
  const businessIds = [...books, ...employers];
  if (businessIds.length === 0) {
    return null;
  }
  return db.transaction(
    async client => {
      await limitTo(client, businessIds);
      const { rows } = await client.query<KeptFile>(
        `SELECT id, owner_id AS "ownerId", storage, storage_key AS "storageKey",
          moved_from AS "movedFrom", name, content_type AS "contentType"
        FROM accounter_schema.files
        WHERE id = $1 AND owner_id = ANY ($2::uuid[])`,
        [fileId, businessIds],
      );
      const file = rows[0];
      if (!file) {
        return null;
      }
      return books.includes(file.ownerId) || (await isReceiptFor(client, file, userId))
        ? file
        : null;
    },
    { readOnly: true },
  );
}

/** From here on the transaction sees these businesses alone, and writes to the first. */
export async function limitTo(client: PoolClient, businessIds: string[]): Promise<void> {
  await client.query(
    `SELECT
      set_config('app.current_business_id', $1, true),
      set_config('app.current_business_scope', $2, true)`,
    [businessIds[0], `{${businessIds.join(',')}}`],
  );
}

/**
 * Whether the file is a receipt that an employee sees in the web app: one of their own, or one that
 * somebody they manage has sent in and nobody has decided about. Who the employee is, is found as
 * `callerEmployee` does (`employee-expenses/helpers/callers.helper.ts`).
 */
async function isReceiptFor(
  client: PoolClient,
  { id, ownerId }: KeptFile,
  userId: string,
): Promise<boolean> {
  const { rows } = await client.query<{ found: boolean }>(
    `WITH accepted AS (
      SELECT id FROM accounter_schema.invitations
      WHERE business_id = $2 AND user_id = $3 AND accepted_at IS NOT NULL
    ), caller AS (
      SELECT COALESCE(
        (
          SELECT business_id FROM accounter_schema.employees
          WHERE owner_id = $2
            AND (user_id = $3 OR (user_id IS NULL AND invitation_id IN (SELECT id FROM accepted)))
          ORDER BY user_id IS NULL
          LIMIT 1
        ),
        (
          SELECT employee_id FROM accounter_schema.expense_employees
          WHERE owner_id = $2
            AND (user_id = $3 OR (user_id IS NULL AND invitation_id IN (SELECT id FROM accepted)))
          ORDER BY user_id IS NULL, created_at
          LIMIT 1
        )
      ) AS employee_id
    )
    SELECT EXISTS (
      SELECT 1
      FROM caller
      JOIN accounter_schema.employee_expenses expense
        ON expense.owner_id = $2 AND expense.receipt_file_id = $1
      LEFT JOIN accounter_schema.expense_employees person
        ON person.employee_id = expense.employee_id
      WHERE expense.employee_id = caller.employee_id
        OR (person.manager_id = caller.employee_id AND expense.status = 'SUBMITTED')
    ) AS found`,
    [id, ownerId, userId],
  );
  return rows[0]!.found;
}
