import { sql } from '@pgtyped/runtime';
import type {
  IDeleteUnlinkedAccountWithoutMembershipsQuery,
  IGetAuth0UserReferencesQuery,
} from '../types.js';

type Queryable = Parameters<typeof getAuth0UserReferences.run>[1];

// Auth0 users are reused across invitations (`createBlockedUser` returns an existing user
// for the email), so an Auth0 user may be cleaned up only once nothing else points at it.
const getAuth0UserReferences = sql<IGetAuth0UserReferencesQuery>`
  SELECT (
    EXISTS (
      SELECT 1 FROM accounter_schema.invitations
      WHERE auth0_user_id = $auth0UserId
        AND ($excludeInvitationId::uuid IS NULL OR id <> $excludeInvitationId::uuid)
    )
    OR EXISTS (
      SELECT 1 FROM accounter_schema.user_accounts
      WHERE auth0_user_id = $auth0UserId
    )
  ) AS "referenced!";
`;

/**
 * Whether an Auth0 user is referenced by any invitation (other than
 * `excludeInvitationId`) or linked to an account, with or without memberships.
 */
export async function isAuth0UserReferenced(
  client: Queryable,
  auth0UserId: string,
  excludeInvitationId: string | null = null,
): Promise<boolean> {
  const [row] = await getAuth0UserReferences.run({ auth0UserId, excludeInvitationId }, client);
  return row?.referenced ?? true;
}

// An invitation's placeholder account, once it has no membership left. Never one linked to Auth0.
const deleteUnlinkedAccountWithoutMemberships = sql<IDeleteUnlinkedAccountWithoutMembershipsQuery>`
  DELETE FROM accounter_schema.user_accounts ua
  WHERE ua.id = $userId!
    AND ua.auth0_user_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id
    );
`;

/**
 * Delete an invitation placeholder's account (`user_accounts`) once its last membership is gone.
 * An account that was ever linked to Auth0, or still has a membership, is left alone.
 */
export async function deletePlaceholderAccountIfUnused(
  client: Queryable,
  userId: string,
): Promise<void> {
  await deleteUnlinkedAccountWithoutMemberships.run({ userId }, client);
}
