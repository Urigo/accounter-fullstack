import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { AuthType } from '../../../shared/types/auth.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { IGetSuperAdminQuery } from '../types.js';
import { AuthContextProvider } from './auth-context.provider.js';

// A row may still name its person by the id they had at Auth0. That counts only until the row knows
// their account.
const getSuperAdmin = sql<IGetSuperAdminQuery>`
  SELECT sa.id
  FROM accounter_schema.super_admins sa
  JOIN accounter_schema.user_accounts ua ON ua.id = $userId!
  WHERE sa.user_id = ua.id
     OR (sa.user_id IS NULL AND sa.auth0_user_id = ua.auth0_user_id)
  LIMIT 1;
`;

/** How someone authenticates who is there themself, not a program they gave a token to. */
const IN_PERSON: ReadonlySet<AuthType | null> = new Set<AuthType>(['session', 'devBypass']);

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
    const rows = await getSuperAdmin.run({ userId: auth.user.userId }, this.db);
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
