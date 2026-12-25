import { GraphQLError } from 'graphql';

/**
 * Read-only roles: a member who may read a business's books and may change nothing.
 *
 * There is one, `demo_viewer`. It reads what an accountant reads, and it is refused twice when it
 * tries to write:
 *
 * - every mutation operation is refused before it runs (`src/plugins/read-only-role-plugin.ts`);
 * - its database transactions are opened `READ ONLY` (`TenantAwareDBClient`), so Postgres refuses
 *   a write that a query makes.
 *
 * Everything that decides by this role goes through the functions below, so that a second
 * read-only role (an auditor, an investor) is one entry in one list.
 *
 * The role is the one of the membership the request acts in (`AuthContext.user.roleId`), as for
 * every other role check.
 */

/** A visitor to a demo company: reads what an accountant reads, changes nothing. */
export const DEMO_VIEWER_ROLE = 'demo_viewer';

const READ_ONLY_ROLES: ReadonlySet<string> = new Set([DEMO_VIEWER_ROLE]);

/** The role whose read access a read-only member is given. */
const READS_AS_ROLE = 'accountant';

/** `extensions.code` of every refusal a read-only member gets for trying to write. */
export const READ_ONLY_ROLE_CODE = 'READ_ONLY_ROLE';

export function isReadOnlyRole(roleId: string | null | undefined): boolean {
  return !!roleId && READ_ONLY_ROLES.has(roleId);
}

/**
 * The role to check a **read** against: the member's own, except that a read-only member reads as
 * an accountant does.
 *
 * Use it only where the check guards something that reads. A check in front of a write, or of a
 * call to an outside service, compares the member's own role, which no list of allowed roles
 * names, so it stays closed.
 */
export function roleForReading(roleId: string): string {
  return isReadOnlyRole(roleId) ? READS_AS_ROLE : roleId;
}

/** Whether the request acts as a read-only member. */
export function isReadOnlyAuth(
  auth: { user?: { roleId: string } | null } | null | undefined,
): boolean {
  return isReadOnlyRole(auth?.user?.roleId);
}

/**
 * Refuses a role the application never hands out. A read-only membership exists only where a seed
 * or a test wrote it: no invitation, tenant bootstrap or API key may carry one, whoever asks.
 */
export function assertRoleCanBeGranted(roleId: string): void {
  if (isReadOnlyRole(roleId)) {
    throw new GraphQLError(`The role ${roleId} cannot be granted through the application`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

/** The error for a mutation root field a read-only member sent. */
export function readOnlyMutationError(fieldName: string): GraphQLError {
  return new GraphQLError(
    `Mutation.${fieldName} is not available: your role in this business can read its books and cannot change them`,
    { extensions: { code: READ_ONLY_ROLE_CODE, coordinate: `Mutation.${fieldName}` } },
  );
}

/** Postgres: a statement that writes ran in a `READ ONLY` transaction. */
const READ_ONLY_SQL_TRANSACTION = '25006';

export function isReadOnlyTransactionError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === READ_ONLY_SQL_TRANSACTION;
}

/**
 * The error for a write Postgres refused in a read-only member's transaction: a query that
 * stores something on the way. The database's own error stays as the cause, for the logs.
 */
export function readOnlyWriteError(cause: unknown): GraphQLError {
  return new GraphQLError(
    'Nothing was saved: your role in this business can read its books and cannot change them',
    {
      extensions: { code: READ_ONLY_ROLE_CODE },
      originalError: cause instanceof Error ? cause : undefined,
    },
  );
}
