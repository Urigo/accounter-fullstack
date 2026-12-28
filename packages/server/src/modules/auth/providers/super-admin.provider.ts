import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { AuthType } from '../../../shared/types/auth.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { IGetSuperAdminQuery } from '../types.js';
import { AuthContextProvider } from './auth-context.provider.js';

// An Auth0 id counts only until the row knows its account. After that, whoever has the login next is
// not the super-admin.
const getSuperAdmin = sql<IGetSuperAdminQuery>`
  SELECT id
  FROM accounter_schema.super_admins
  WHERE user_id = $userId!
     OR (user_id IS NULL AND auth0_user_id = $auth0UserId)
  LIMIT 1;
`;

/** How someone authenticates who is there themself, not a program they gave a token to. */
const IN_PERSON: ReadonlySet<AuthType | null> = new Set<AuthType>(['session', 'jwt', 'devBypass']);

@Injectable({ scope: Scope.Operation, global: true })
export class SuperAdminProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  /** Whether the caller is a platform operator. Never true for an API key or an access token. */
  public async isSuperAdmin(): Promise<boolean> {
    const auth = await this.authContextProvider.getAuthContext();
    if (!auth?.user || !IN_PERSON.has(auth.authType)) {
      return false;
    }
    const { userId, auth0UserId } = auth.user;
    const rows = await getSuperAdmin.run({ userId, auth0UserId }, this.db);
    return rows.length > 0;
  }

  /** Refuses everyone but a platform operator, and returns who they are. */
  public async requireSuperAdmin(): Promise<{ userId: string }> {
    const auth = await this.authContextProvider.getAuthContext();
    if (!auth?.user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    if (!(await this.isSuperAdmin())) {
      throw new GraphQLError('Super-admin access required', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return { userId: auth.user.userId };
  }
}
