import { sql } from '@pgtyped/runtime';
import type {
  IDeletePlaceholderAccountQuery,
  IDeletePlaceholderMembershipQuery,
} from '../types.js';

type Queryable = Parameters<typeof deletePlaceholderAccount.run>[1];

const deletePlaceholderMembership = sql<IDeletePlaceholderMembershipQuery>`
  DELETE FROM accounter_schema.business_users bu
  USING accounter_schema.user_accounts ua
  WHERE ua.id = bu.user_id
    AND ua.is_placeholder
    AND bu.user_id = $userId!
    AND bu.business_id = $businessId!;
`;

const deletePlaceholderAccount = sql<IDeletePlaceholderAccountQuery>`
  DELETE FROM accounter_schema.user_accounts ua
  WHERE ua.id = $userId!
    AND ua.is_placeholder
    AND NOT EXISTS (
      SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id
    );
`;

/**
 * An invitation belongs to a user of the business from the start, so until someone accepts it that
 * user is a placeholder: an account with no login and no address. This deletes it with its
 * membership, and the invitation too if that still points at it. An account that anyone ever signed
 * in to is left alone.
 */
export async function deletePlaceholder(
  client: Queryable,
  placeholder: { userId: string; businessId: string },
): Promise<void> {
  await deletePlaceholderMembership.run(placeholder, client);
  await deletePlaceholderAccount.run(placeholder, client);
}
