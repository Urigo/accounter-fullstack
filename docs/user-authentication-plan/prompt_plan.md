# LLM Implementation Prompts - User Authentication System (Auth0 Integration)

> **History.** The plan that signing in with Auth0 was built from, kept as the record of how it came
> to be. Accounter signs people in itself now, and support for Auth0 is gone: see
> [Authentication Architecture](../architecture/authentication.md) and
> [Moving off Auth0](../operations/moving-off-auth0.md).

This document contains step-by-step prompts for implementing the user authentication system using
Auth0 as the external identity provider. Each prompt is designed to be self-contained, build on
previous work, and result in fully integrated, tested code.

**Authentication Strategy**: Auth0 handles all user authentication (login, signup, password
management, email verification, JWT issuance). The local system handles business authorization,
role-based access control, and API key management.

---

## How to Use These Prompts

1. **Execute prompts sequentially** - each builds on the previous
2. **Review generated code** before moving to the next prompt
3. **Run tests** after each step to validate progress
4. **Adjust as needed** if your codebase structure differs
5. **Don't skip steps** - later prompts assume earlier work is complete
6. **Auth0 Configuration Required**: Complete Auth0 tenant setup before starting Phase 4

---

## Phase 1: Foundation & Database Schema

### Prompt 1.1: Pre-Migration Table Rename

``

CONTEXT: You are working on the Accounter application, a financial management system. The current
database has a table called`accounter_schema.users` which actually stores business information, not
user accounts. We need to rename this table to prepare for a new Auth0-based user authentication
system.

TASK: Create a PostgreSQL migration that renames the existing `users` table to
`legacy_business_users`.

REQUIREMENTS:

1. Create a new migration file in `packages/migrations/src/` following the existing naming
   convention (timestamp + descriptive name)
2. Use `ALTER TABLE accounter_schema.users RENAME TO legacy_business_users;`
3. Add a comment explaining why this rename is necessary (preparing for Auth0 integration)
4. PostgreSQL will automatically update all foreign key constraints - verify this with a comment in
   the migration
5. Create a rollback migration that reverts the change
6. Add an integration test that:
   - Runs the migration
   - Verifies the table was renamed
   - Verifies all foreign keys still reference the correct table
   - Runs the rollback and verifies the original state

EXPECTED OUTPUT:

- Migration file: `packages/migrations/src/YYYY-MM-DD-HH-MM-rename-users-to-legacy-businesses.sql`
- Rollback file:
  `packages/migrations/src/YYYY-MM-DD-HH-MM-rename-users-to-legacy-businesses-rollback.sql`
- Test file: `packages/migrations/src/__tests__/rename-users-migration.test.ts`
- All tests passing

INTEGRATION: This migration must run before creating the new user authentication tables. Ensure it's
ordered correctly in the migration sequence.

``

---

### Prompt 1.2: Core User Tables Migration (Auth0 Schema)

``

CONTEXT: You've successfully renamed the legacy users table. Now we need to create the foundational
tables for the new Auth0-integrated authentication system. This includes business-user mappings
(Auth0 users to local businesses), roles, and permissions.

**CRITICAL**: Auth0 manages user authentication data (email, password, email verification). We DO
NOT create `users`, `user_accounts`, `user_refresh_tokens`, or `email_verification_tokens` tables.
Only the business-to-user mapping is stored locally.

TASK: Create a PostgreSQL migration that defines the core user authentication schema for Auth0
integration.

REQUIREMENTS:

1. Create migration file in `packages/migrations/src/` with timestamp naming
2. Create the following tables with exact schema:

**business_users table:**

- user_id: UUID, primary key, default gen_random_uuid()
- auth0_user_id: TEXT, unique, nullable (populated on first login after Auth0 account activation)
- business_id: UUID, foreign key to businesses_admin.id, not null, ON DELETE CASCADE
- role_id: TEXT, foreign key to roles.id, not null
- created_at: TIMESTAMPTZ, not null, default NOW()
- updated_at: TIMESTAMPTZ, not null, default NOW()
- Composite primary key on (user_id, business_id) to support M:N relationships

**roles table:**

- id: TEXT, primary key
- name: TEXT, unique, not null
- description: TEXT
- created_at: TIMESTAMPTZ, not null, default NOW()

**permissions table:** (for future use, not initially enforced)

- id: TEXT, primary key
- name: TEXT, unique, not null
- description: TEXT
- created_at: TIMESTAMPTZ, not null, default NOW()

**role_permissions table:** (for future use, not initially enforced)

- role_id: TEXT, foreign key to roles.id, ON DELETE CASCADE
- permission_id: TEXT, foreign key to permissions.id, ON DELETE CASCADE
- Primary key on (role_id, permission_id)

3. Add indexes:
   - business_users.auth0_user_id (for login lookups)
   - business_users.business_id (for joins)

4. Seed data:
   - Roles: 'business_owner', 'accountant', 'employee', 'scraper'
   - Permissions: 'manage:users', 'view:reports', 'issue:docs', 'insert:transactions'
   - Default role_permissions mappings:
     - business_owner: all permissions
     - accountant: view:reports, issue:docs
     - employee: view:reports
     - scraper: insert:transactions

5. Add trigger for business_users.updated_at auto-update

6. Create rollback migration

7. Write integration tests:
   - Verify all tables created
   - Verify seed data loaded
   - Verify constraints work (auth0_user_id uniqueness, FK cascades)
   - Verify indexes exist
   - Verify composite primary key works

EXPECTED OUTPUT:

- Migration file: `packages/migrations/src/YYYY-MM-DD-HH-MM-create-core-user-tables.sql`
- Rollback file: `packages/migrations/src/YYYY-MM-DD-HH-MM-create-core-user-tables-rollback.sql`
- Test file: `packages/migrations/src/__tests__/core-user-tables.test.ts`
- All tests passing
- Seed data query results documented in test output

INTEGRATION: This migration builds on the table rename from Prompt 1.1. Ensure the migration runs
after that one. Note that `user_id` is generated on invitation creation (pre-registration), while
`auth0_user_id` is populated after the user completes Auth0 password setup and logs in for the first
time.

``

---

### Prompt 1.3: Invitations and API Keys Tables

``

CONTEXT: The core business-user mapping and roles tables are now in place. Next, we need to create
tables for invitation management (Auth0 pre-registration) and API key authentication (independent of
Auth0).

TASK: Create a PostgreSQL migration for invitations and API keys.

REQUIREMENTS:

1. Create migration file following the established pattern

2. Create the following tables:

**invitations table:**

- id: UUID, primary key, default gen_random_uuid()
- business_id: UUID, foreign key to businesses_admin.id, ON DELETE CASCADE
- email: TEXT, not null
- role_id: TEXT, foreign key to roles.id, not null
- token: TEXT, unique, not null (64-character cryptographically secure random string)
- auth0_user_created: BOOLEAN, default FALSE (tracks whether Auth0 Management API call succeeded)
- auth0_user_id: TEXT, nullable (stores Auth0 user ID from pre-registration, used for cleanup)
- invited_by_user_id: UUID, foreign key to business_users.user_id, nullable (tracks which admin
  created the invitation)
- accepted_at: TIMESTAMPTZ, nullable (single-use token tracking, NULL until accepted)
- expires_at: TIMESTAMPTZ, not null (typically 7 days from creation)
- created_at: TIMESTAMPTZ, not null, default NOW()

**api_keys table:**

- id: UUID, primary key, default gen_random_uuid()
- business_id: UUID, foreign key to businesses_admin.id, ON DELETE CASCADE
- role_id: TEXT, foreign key to roles.id, not null
- key_hash: TEXT, not null, unique (SHA-256 hash of the key)
- name: TEXT (e.g., "Production Scraper")
- last_used_at: TIMESTAMPTZ (for auditing, updated hourly to prevent write amplification)
- created_at: TIMESTAMPTZ, not null, default NOW()

3. Add indexes:
   - invitations.token (unique constraint already provides this)
   - invitations.business_id
   - invitations.expires_at (for cleanup job queries)
   - api_keys.key_hash (unique constraint already provides this)
   - api_keys.business_id

4. Add comments to clarify Auth0 integration:
   - Comment on invitations table: "Pre-registration flow: invitation created → Auth0 user created
     (blocked) → user sets password → accepts invitation → Auth0 user unblocked"
   - Comment on api_keys table: "API keys are independent of Auth0, used for programmatic access
     (e.g., scraper role)"

5. Create rollback migration

6. Write integration tests:
   - Verify tables created with correct schema
   - Verify constraints work (token uniqueness, email format, FK cascades)
   - Verify indexes exist
   - Test invitation flow fields (auth0_user_created, auth0_user_id, accepted_at)

EXPECTED OUTPUT:

- Migration file: `packages/migrations/src/YYYY-MM-DD-HH-MM-create-invitations-apikeys-tables.sql`
- Rollback file:
  `packages/migrations/src/YYYY-MM-DD-HH-MM-create-invitations-apikeys-tables-rollback.sql`
- Test file: `packages/migrations/src/__tests__/invitations-apikeys-tables.test.ts`
- All tests passing

INTEGRATION: This migration builds on the business_users and roles tables from Prompt 1.2.
Invitations will be used to trigger Auth0 Management API calls to create users with blocked status.
API keys provide authentication independent of Auth0 for automated processes.

``

---

### Prompt 1.4: Audit Logs Table

``

CONTEXT: User authentication tables are complete. Now we need to add support for API key
authentication (for automated scrapers) and audit logging for security compliance.

TASK: Create a PostgreSQL migration for API keys and audit logs.

REQUIREMENTS:

1. Create migration file following the established pattern

2. Create the following tables:

**api_keys table:**

- id: UUID, primary key, default gen_random_uuid()
- business_id: UUID, foreign key to businesses_admin.id, ON DELETE CASCADE, not null
- role_id: TEXT, foreign key to roles.id, ON DELETE RESTRICT, not null
- key_hash: TEXT, not null, unique
- name: TEXT, not null (descriptive name like "Production Scraper")
- last_used_at: TIMESTAMPTZ, nullable
- created_at: TIMESTAMPTZ, not null, default NOW()
- revoked_at: TIMESTAMPTZ, nullable

**audit_logs table:**

- id: UUID, primary key, default gen_random_uuid()
- business_id: UUID, foreign key to businesses_admin.id, ON DELETE SET NULL, nullable
- user_id: UUID, foreign key to users.id, ON DELETE SET NULL, nullable
- action: TEXT, not null (e.g., 'USER_LOGIN', 'INVOICE_UPDATE')
- entity: TEXT, nullable (e.g., 'Invoice', 'User')
- entity_id: TEXT, nullable
- details: JSONB, nullable
- ip_address: TEXT, nullable
- created_at: TIMESTAMPTZ, not null, default NOW()

3. Add indexes:
   - api_keys.business_id
   - api_keys.key_hash (for fast authentication lookups)
   - audit_logs.business_id, created_at (composite for time-range queries)
   - audit_logs.user_id
   - audit_logs.action

4. Add check constraint:
   - api_keys: revoked_at IS NULL OR revoked_at > created_at

5. Create rollback migration

6. Write integration tests:
   - Verify API key creation and lookup by hash
   - Verify audit log insertion with JSONB details
   - Verify cascade behavior (deleting business cascades to api_keys)
   - Test query performance on audit_logs with indexes
   - Verify nullable fields work (system actions with no user_id)

EXPECTED OUTPUT:

- Migration file: `packages/migrations/src/YYYY-MM-DD-HH-MM-create-apikeys-audit-tables.sql`
- Rollback file
- Test file: `packages/migrations/src/__tests__/apikeys-audit-tables.test.ts`
- All tests passing

INTEGRATION: Depends on previous migrations. Ensure migration ordering is correct.

``

---

### Prompt 1.5: Permission Override Tables

``

CONTEXT: While the initial implementation will use role-based permissions only, we need to
future-proof for granular user-level and API-key-level permission overrides. This allows special
cases like "grant this specific user the ability to delete invoices" without creating a new role.

TASK: Create a PostgreSQL migration for permission override tables.

REQUIREMENTS:

1. Create migration file following the established pattern

2. Create ENUM type:
   - grant_type_enum: ('grant', 'revoke')

3. Create the following tables:

**user_permission_overrides table:**

- id: UUID, primary key, default gen_random_uuid()
- user_id: UUID, foreign key to users.id, ON DELETE CASCADE, not null
- business_id: UUID, foreign key to businesses_admin.id, ON DELETE CASCADE, not null
- permission_id: TEXT, foreign key to permissions.id, ON DELETE CASCADE, not null
- grant_type: grant_type_enum, not null
- created_at: TIMESTAMPTZ, not null, default NOW()
- Unique constraint on (user_id, business_id, permission_id)

**api_key_permission_overrides table:**

- id: UUID, primary key, default gen_random_uuid()
- api_key_id: UUID, foreign key to api_keys.id, ON DELETE CASCADE, not null
- permission_id: TEXT, foreign key to permissions.id, ON DELETE CASCADE, not null
- grant_type: grant_type_enum, not null
- created_at: TIMESTAMPTZ, not null, default NOW()
- Unique constraint on (api_key_id, permission_id)

4. Add indexes:
   - user_permission_overrides: (user_id, business_id)
   - api_key_permission_overrides: api_key_id

5. Add comments:
   - "These tables are initially unpopulated but ready for future granular permissions feature"
   - "grant_type='grant' adds permission, 'revoke' removes it"

6. Create rollback migration

7. Write integration tests:
   - Verify tables created successfully
   - Verify ENUM values enforced
   - Verify unique constraints work
   - Insert test overrides and verify retrieval
   - Test FK cascades

EXPECTED OUTPUT:

- Migration file: `packages/migrations/src/YYYY-MM-DD-HH-MM-create-permission-overrides.sql`
- Rollback file
- Test file: `packages/migrations/src/__tests__/permission-overrides.test.ts`
- All tests passing

INTEGRATION: Depends on:

- users table (Prompt 1.2)
- permissions table (Prompt 1.2)
- business_users table (Prompt 1.3)
- api_keys table (Prompt 1.4)

These tables will be used by PermissionResolutionProvider in Phase 4.

``

---

## Phase 2: Core Database Providers

### Prompt 2.1: DBProvider Singleton Setup (Verification & Enhancement)

``

CONTEXT: You've created all the database tables. The application already has a DBProvider singleton
at `packages/server/src/modules/app-providers/db.provider.ts`, but we need to verify it meets all
requirements and enhance it as needed. The application uses a connection pool pattern with two
access levels:

1. System-level (migrations, background jobs) - direct pool access
2. Request-level (GraphQL operations) - tenant-aware with RLS enforcement

TASK: Verify and enhance the existing DBProvider singleton to ensure it's ready for the Auth0
authentication system.

REQUIREMENTS:

1. Review existing file: `packages/server/src/modules/app-providers/db.provider.ts`

2. Verify DBProvider has:
   - `@Injectable({ scope: Scope.Singleton })` from graphql-modules
   - Accepts pg.Pool in constructor (injected from GraphQL modules setup)
   - `public pool` property for direct access (migrations, background jobs)
   - `query<T>(text: string, params?: any[]): Promise<QueryResult<T>>` method
   - `healthCheck(): Promise<boolean>` method (runs SELECT 1)

3. Add if missing:
   - Connection pool configuration validation
   - Cleanup on shutdown (if not already handled by dependency injection)
   - JSDoc comments explaining system-level vs request-level access

4. Verify/add unit tests:
   - Pool initializes correctly
   - healthCheck returns true when database available
   - healthCheck returns false when database unavailable
   - query method executes successfully
   - Public pool property accessible

5. Verify/add integration tests:
   - Pool doesn't exceed max connections
   - Failed queries don't leak connections
   - Health check works in production environment

EXPECTED OUTPUT:

- Verified/Enhanced: `packages/server/src/modules/app-providers/db.provider.ts`
- New/Updated Tests: `packages/server/src/modules/app-providers/__tests__/db.provider.test.ts`
- All tests passing
- Documentation comments in code

INTEGRATION: This provider will be:

- Used directly by migrations and background jobs (via public `pool` property)
- Wrapped by TenantAwareDBClient for GraphQL operations (next prompt)
- Already registered as singleton in GraphQL modules

NOTES: The existing DBProvider is functional. Main task is to verify it meets all requirements, add
the `healthCheck()` method if missing, ensure the `pool` property is public, and create
comprehensive tests.

``

---

### Prompt 2.2: Auth Plugin V2 (HTTP-Level Auth Extraction - Preparatory)

``

CONTEXT: You've verified the DBProvider singleton. Now we need to create a NEW lightweight plugin
for future Auth0 integration WITHOUT breaking the existing authentication system. This plugin will
be created alongside the current auth plugin and activated later in Phase 4.

**CRITICAL**: This is a PREPARATORY step. DO NOT modify or replace the existing auth-plugin.ts.
Existing authentication must remain fully functional.

**Architecture Note**: This follows the Separation of Concerns principle where plugins handle
HTTP-level tasks and providers handle business logic.

TASK: Create NEW auth plugin (v2) that will be used for Auth0 integration, without affecting
existing authentication.

REQUIREMENTS:

1. Create NEW file: `packages/server/src/plugins/auth-plugin-v2.ts`
   - DO NOT modify existing `auth-plugin.ts`
   - Existing auth must remain active and functional

2. Implement `authPluginV2()` using `useExtendContext` from graphql-yoga:
   - Extract `Authorization: Bearer <token>` header
   - Extract `X-API-Key` header
   - Add `rawAuth` object to Yoga context:
     ```typescript
     interface RawAuth {
       authType: 'jwt' | 'apiKey' | null
       token: string | null
     }
     ```
   - **DO NOT**: Verify JWT signature, query database, or resolve permissions (delegated to
     AuthContextProvider)

3. Update `packages/server/src/index.ts`:
   - Add `authPlugin()` as FIRST plugin in array (before `useGraphQLModules`)
   - Plugin order critical: `authPlugin` → `useGraphQLModules` → `useDeferStream` → `useHive`
   - Remove old basic-auth plugin if exists

4. Handle edge cases:
   - Malformed Authorization header (e.g., missing "Bearer" prefix)
   - Both Authorization and X-API-Key present (JWT takes precedence)
   - Empty tokens
   - Multiple Authorization headers (use first)

5. Write unit tests:
   - JWT token extracted correctly from `Authorization: Bearer <token>`
   - API key extracted correctly from `X-API-Key: <key>`
   - Malformed headers handled gracefully (return null)
   - Missing auth headers result in `{ authType: null, token: null }`
   - JWT precedence when both headers present

6. Write integration tests:
   - `rawAuth` available in Yoga context
   - Plugin does NOT verify token (verification deferred to provider)
   - Plugin order correct (runs before GraphQL Modules)

**Code Example**:

```typescript
// packages/server/src/plugins/auth-plugin-v2.ts
import { useExtendContext } from 'graphql-yoga'
import type { Plugin } from '@envelop/types'

export interface RawAuth {
  authType: 'jwt' | 'apiKey' | null
  token: string | null
}

export const authPluginV2 = (): Plugin => {
  return useExtendContext(async yogaContext => {
    const request = yogaContext.request
    const authHeader = request.headers.get('authorization')
    const apiKeyHeader = request.headers.get('x-api-key')

    // JWT takes precedence
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim()
      return {
        rawAuth: {
          authType: 'jwt' as const,
          token: token || null
        }
      }
    }

    // Fallback to API key
    if (apiKeyHeader) {
      return {
        rawAuth: {
          authType: 'apiKey' as const,
          token: apiKeyHeader.trim() || null
        }
      }
    }

    // Unauthenticated
    return {
      rawAuth: {
        authType: null,
        token: null
      }
    }
  })
}
```

EXPECTED OUTPUT:

- NEW file: `packages/server/src/plugins/auth-plugin-v2.ts`
- Updated: `packages/server/src/environment.ts` (USE_AUTH0 flag)
- Tests: `packages/server/src/plugins/__tests__/auth-plugin-v2.test.ts`
- All tests passing (isolated tests, not integration yet)
- **Existing `auth-plugin.ts` UNCHANGED**
- **Server still uses existing auth plugin**

INTEGRATION: This plugin will provide `rawAuth` to the Yoga context in Phase 4. For now, it's tested
in isolation. The AuthContextV2Provider (Prompt 2.4) will consume `rawAuth` to verify JWT signatures
and create structured `AuthContext`.

VALIDATION:

- New auth plugin file created successfully
- Auth headers extracted correctly in isolation tests
- Plugin does not perform verification (delegated to provider)
- **Existing auth plugin still active and functional**
- **Server starts without errors**
- **Existing users can still log in**
- USE_AUTH0 flag defaults to false

RISK: Very Low (no changes to existing auth, purely additive)

``

---

### Prompt 2.3: TenantAwareDBClient (Request-Scoped) - Preparatory

``

CONTEXT: The auth plugin extracts raw auth data. Now we need a request-scoped database client that
enforces Row-Level Security (RLS) by setting PostgreSQL session variables. This is the PRIMARY
security boundary of the application.

**IMPORTANT**: This is PREPARATORY infrastructure. TenantAwareDBClient will be registered as a
GraphQL Modules provider (Prompt 2.6) and available via DI injection, but won't function correctly
until Auth0 is activated (Phase 4) and AuthContext is properly populated. At this stage, it should
handle null auth context gracefully (throw descriptive error).

TASK: Create a TenantAwareDBClient class that wraps database access with automatic RLS context
setting, with graceful handling of null auth context.

REQUIREMENTS:

1. Create file: `packages/server/src/modules/app-providers/tenant-db-client.ts`

2. Implement TenantAwareDBClient class:
   - Use `@Injectable({ scope: Scope.Operation })` (one instance per GraphQL request)
   - Constructor dependencies:
     - DBProvider (singleton, provides pool access)
     - `@Inject(AUTH_CONTEXT) authContext: AuthContext | null = null` (request-scoped, NULLABLE with
       default value)
     - **CRITICAL**: Default value required because AUTH_CONTEXT not registered until Phase 4

3. Implement transaction management:
   - Private properties:
     - activeClient: PoolClient | null
     - transactionDepth: number (for savepoint tracking)

   - query<T>(text: string, params?: any[]): Promise<QueryResult<T>>
     - **First: Validate auth context** (throw error if null: "Auth context not available.
       TenantAwareDBClient requires active authentication.")
     - If no active transaction, start one
     - Execute query using active client
     - Return result

   - transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>
     - **First: Validate auth context** (throw error if null)
     - If no active transaction: a. Get client from pool b. BEGIN c. SET LOCAL
       app.current_business_id = $1 d. SET LOCAL app.current_user_id = $2 e. SET LOCAL app.auth_type
       = $3 f. Execute fn(client) g. COMMIT h. Release client
     - If already in transaction (nested): a. Create savepoint (SAVEPOINT sp\_${transactionDepth})
       b. Execute fn(client) c. RELEASE SAVEPOINT d. On error: ROLLBACK TO SAVEPOINT, then rethrow

   - dispose(): Promise<void>
     - If activeClient exists: rollback and release
     - Called automatically by GraphQL context cleanup

4. RLS variable setting (when authContext exists):
   - Extract businessId from authContext.tenant.businessId
   - Extract userId from authContext.user?.userId (or NULL for API keys)
   - Extract authType from authContext.authType
   - **If authContext is null**: throw GraphQLError with code 'UNAUTHENTICATED'

5. Write unit tests:
   - **Null auth context throws descriptive error**
   - Transaction starts and commits successfully (with mock auth context)
   - RLS variables set correctly
   - Nested transactions use savepoints
   - Transaction reuse (multiple queries in same transaction)
   - Error handling rolls back transaction
   - dispose() releases connection

6. Write integration tests (with mock auth):
   - Verify SET LOCAL variables visible to queries in transaction
   - Verify isolation between concurrent requests
   - Verify savepoints work for nested transactions
   - Verify connection returned to pool after dispose
   - Load test: 100 concurrent requests don't leak connections

EXPECTED OUTPUT:

- Implementation: `packages/server/src/modules/app-providers/tenant-db-client.ts`
- Tests: `packages/server/src/modules/app-providers/__tests__/tenant-db-client.test.ts`
- All tests passing (using mock AuthContext)
- Comprehensive JSDoc comments explaining RLS enforcement
- **Null auth handling**: Throws clear error message when auth not available
- **Compilation succeeds**: TypeScript accepts `AuthContext | null`

INTEGRATION: This class will be:

- Registered in GraphQL Modules as Operation-scoped provider (Prompt 2.6)
- Available via DI injection into providers (Prompt 2.6)
- **NOT YET FUNCTIONAL**: Requires AuthContext to be populated (happens in Phase 4)
- Injected into providers ONLY AFTER Auth0 activation (Prompt 4.7 migration)

**IMPORTANT NOTES**:

1. **Pre-Auth0 Behavior**: If called before Auth0 activation, throws error (acceptable - nothing
   calls it yet)
2. **Post-Auth0 Behavior**: AuthContext populated, TenantAwareDBClient fully functional
3. **Migration Path**: Providers migrate from `DBProvider` → `TenantAwareDBClient` in Prompt 4.7
   (after Auth0 active)

Next prompts will create the AuthContextProvider (2.4) and AUTH_CONTEXT injection token (2.5) that
this depends on.

``

---

### Prompt 2.4: Auth Context Provider V2 (Auth0 JWT Verification - Preparatory)

``

CONTEXT: The authPluginV2 extracts raw JWT tokens from headers (Prompt 2.2). Now we need to create a
NEW provider that will verify Auth0 JWT signatures in the future, WITHOUT breaking existing
authentication.

**CRITICAL**: This is PREPARATORY code. DO NOT register this provider in GraphQL Modules DI yet.
Existing authentication must remain fully functional. This provider will be activated in Phase 4.

**Architecture Note**: This will be an Operation-scoped provider that processes `rawAuth` from Yoga
context and creates structured `AuthContext` for injection across all modules.

TASK: Create AuthContextV2Provider that verifies Auth0 JWTs and maps Auth0 user IDs to local
business/role data (preparatory code, not activated yet).

REQUIREMENTS:

1. Create NEW file: `packages/server/src/modules/auth/providers/auth-context-v2.provider.ts`
   - DO NOT modify existing auth context provider (if any)
   - This is preparatory code, will be activated in Phase 4

2. Define TypeScript interfaces in `packages/server/src/shared/types/auth.ts` (if not already
   present):

   ```typescript
   export type AuthType = 'jwt' | 'apiKey' | 'system'

   export interface AuthUser {
     userId: string
     email: string
     roleId: string
     permissions: string[]
     emailVerified: boolean
     permissionsVersion: number
   }

   export interface TenantContext {
     businessId: string
     businessName?: string
   }

   export interface AuthContext {
     authType: AuthType
     user?: AuthUser
     tenant: TenantContext
     accessTokenExpiresAt?: number
   }
   ```

3. Install `jose` library for Auth0 JWT verification:

   ```bash
   yarn add jose
   ```

4. Implement AuthContextV2Provider:
   - Use `@Injectable({ scope: Scope.Operation })`
   - Export as named export: `export class AuthContextV2Provider`
   - Constructor dependencies:
     - `rawAuth: RawAuth` (will come from Yoga context via authPluginV2 in Phase 4)
     - `dbProvider: DBProvider` (for getting pool to create TenantAwareDBClient)
     - `env: Environment` (for Auth0 configuration)
   - **Note**: This provider is NOT registered in DI yet, so constructor won't be called until Phase
     4

5. **DO NOT** register this provider in `modules-app.ts` yet:
   - Keep existing auth provider active
   - This will be registered in Phase 4, Step 4.4 (Parallel Testing)
   - `getAuthContext(): Promise<AuthContext | null>`
     - If `rawAuth.authType === 'jwt'`: a. Verify JWT signature using `jose` library and Auth0 JWKS
       endpoint b. Validate issuer (`iss` claim matches Auth0 domain) c. Validate audience (`aud`
       claim matches API identifier) d. Check expiration (`exp` claim) e. Extract Auth0 user ID from
       `sub` claim (format: `auth0|507f1f77bcf86cd799439011`) f. Query database to map
       `auth0_user_id` to local `user_id` and business/role:
       ```sql
       SELECT bu.user_id, bu.business_id, bu.role_id
       FROM accounter_schema.business_users bu
       WHERE bu.auth0_user_id = $1
       LIMIT 1
       ```
       g. Return AuthContext with user and tenant data
     - If `rawAuth.authType === 'apiKey'`: a. Return null for now (placeholder, implement in
       Phase 7)
     - If `rawAuth.authType === null`: a. Return null (unauthenticated request)

6. Auth0 JWT verification (using `jose` library):
   - Fetch JWKS from Auth0: `https://{domain}/.well-known/jwks.json`
   - Use `createRemoteJWKSet` for automatic key rotation handling
   - Use `jwtVerify` with options:

     ```typescript
     import { jwtVerify, createRemoteJWKSet } from 'jose'

     const JWKS = createRemoteJWKSet(new URL(`https://${env.auth0.domain}/.well-known/jwks.json`))

     const { payload } = await jwtVerify(token, JWKS, {
       issuer: `https://${env.auth0.domain}/`,
       audience: env.auth0.audience
     })

     const auth0UserId = payload.sub // e.g., "auth0|507f1f77bcf86cd799439011"
     ```

   - Handle errors gracefully:
     - Expired token: return null (not throw)
     - Invalid signature: return null
     - Invalid issuer/audience: return null
     - Network errors fetching JWKS: log error, return null
     - User not found in local database: return null (user hasn't accepted invitation yet)

7. Write unit tests:
   - Valid JWT parsed correctly
   - Expired JWT returns null
   - Invalid signature returns null
   - Malformed token returns null
   - Missing token returns null
   - All AuthUser fields extracted from payload

8. Write integration tests:
   - AuthContext available in resolver context
   - Context isolated between concurrent requests
   - JWT refresh doesn't affect other requests

EXPECTED OUTPUT:

- Types: `packages/server/src/shared/types/auth.ts`
- Implementation: `packages/server/src/modules/app-providers/auth-context.provider.ts`
- Tests: `packages/server/src/modules/app-providers/__tests__/auth-context.test.ts`
- All tests passing

INTEGRATION: This provider will be:

- Registered in GraphQL context creation
- Injected into TenantAwareDBClient
- Available to all resolvers for authorization checks

Next prompts will register AUTH_CONTEXT injection token (2.5) and wire database client into
resolvers (2.6).

``

---

### Prompt 2.5: Define AUTH_CONTEXT_V2 Injection Token (Preparatory)

``

CONTEXT: AuthContextV2Provider is created but not yet registered in DI (Prompt 2.4). Before we can
use it, we need to define the injection token that modules will use to access auth context. This is
PREPARATORY work - the token won't be used until Phase 4.

**CRITICAL**: This step only DEFINES the token. DO NOT register it as a provider in `modules-app.ts`
yet. Existing auth system must remain fully functional.

**Architecture Note**: Injection tokens enable type-safe, cross-module access to request-scoped
context without tight coupling between modules.

TASK: Define AUTH_CONTEXT_V2 injection token for future use (not registered yet).

REQUIREMENTS:

1. Update `packages/server/src/shared/tokens.ts` to add NEW token:

1. Update `packages/server/src/shared/tokens.ts` to add NEW token:

   ```typescript
   import { InjectionToken } from 'graphql-modules'
   import type { AuthContext } from './types/auth'

   // Keep existing tokens (AUTH_CONTEXT, ENVIRONMENT, etc.) unchanged
   export const AUTH_CONTEXT_V2 = new InjectionToken<AuthContext | null>('AUTH_CONTEXT_V2')
   ```

1. **DO NOT** update `modules-app.ts` providers yet:
   - Keep existing AUTH_CONTEXT provider active
   - AUTH_CONTEXT_V2 will be registered in Phase 4, Step 4.4 (Parallel Testing)
   - This ensures existing auth remains fully functional

1. **DO NOT** inject AUTH_CONTEXT_V2 into TenantAwareDBClient yet:
   - TenantAwareDBClient should continue using existing auth context
   - This will be updated in Phase 4

1. Write unit tests (token definition only):

   ```typescript
   // packages/server/src/shared/__tests__/tokens.test.ts
   import { AUTH_CONTEXT_V2 } from '../tokens'

   describe('AUTH_CONTEXT_V2 Token', () => {
     it('should be defined', () => {
       expect(AUTH_CONTEXT_V2).toBeDefined()
       expect(AUTH_CONTEXT_V2.toString()).toContain('AUTH_CONTEXT_V2')
     })
   })
   ```

EXPECTED OUTPUT:

- Updated: `packages/server/src/shared/tokens.ts` (AUTH_CONTEXT_V2 defined)
- Tests: `packages/server/src/shared/__tests__/tokens.test.ts`
- All tests passing
- **`modules-app.ts` UNCHANGED** (existing auth still active)
- **`TenantAwareDBClient` UNCHANGED** (uses existing auth)
- **Server functionality UNCHANGED** (no integration yet)

INTEGRATION: This token will be:

- Registered as a provider in Phase 4, Step 4.4 (Parallel Testing)
- Injected into TenantAwareDBClient in Phase 4, Step 4.6 (The Switch)
- Used across all modules for auth access after cutover

VALIDATION:

- Token defined and exported correctly
- TypeScript compilation succeeds
- Token type is `InjectionToken<AuthContext | null>`
- No impact on existing authentication system
- Server starts and runs normally

RISK: Very Low (just a type definition, not used yet)

INTEGRATION: AUTH_CONTEXT token will be used by:

- TenantAwareDBClient (for RLS context)
- All provider classes needing auth (via `@Inject(AUTH_CONTEXT)`)
- AdminContextProvider (next prompt)
- Authorization providers

VALIDATION:

- AUTH_CONTEXT injectable in all providers
- Request-scoped isolation verified
- No singleton leakage

RISK: Low (standard DI pattern)

``

---

### Prompt 2.6: Register TenantAwareDBClient Provider

````

CONTEXT: You've created the DBProvider, TenantAwareDBClient, and Auth Context Provider (preparatory
code). Now we need to register TenantAwareDBClient in the GraphQL Modules DI system so it can be
injected into providers. This is a NON-BREAKING change - we're making it available via DI but NOT
migrating any modules yet (migration happens in Phase 4 after Auth0 activation).

**Architecture Note**: Your application follows a clean resolver → provider → database pattern:
- Resolvers delegate to providers
- Providers inject TenantAwareDBClient via constructor DI
- No need to extend Yoga context (pure GraphQL Modules DI approach)

See:

- https://the-guild.dev/graphql/modules/docs/di/introduction
- https://the-guild.dev/graphql/modules/docs/di/scopes

TASK: Register TenantAwareDBClient as an operation-scoped provider in GraphQL Modules. DO NOT
migrate any modules - providers continue using `DBProvider` or `context.pool` (unchanged).

REQUIREMENTS:

**1. Register TenantAwareDBClient Provider** (`packages/server/src/modules-app.ts`):

```typescript
// In createApplication({ providers: [...] })
import { TenantAwareDBClient } from './modules/app-providers/tenant-db-client.js'

export const application = createApplication({
  modules: [
    /* existing modules */
  ],
  providers: [
    DBProvider,
    TenantAwareDBClient, // Operation-scoped, available via DI
    // ... other providers
  ]
})
````

**2. Verify TenantAwareDBClient is Injectable**:

- Ensure TenantAwareDBClient has `@Injectable({ scope: Scope.Operation })` decorator
- Ensure it injects:
  - `DBProvider` (singleton)
  - `@Inject(AUTH_CONTEXT) authContext: AuthContext | null = null` (with default null)
  - `@Inject(CONTEXT) context: AccounterContext` (TEMPORARY - for Phase 3-4 fallback)
- **CRITICAL**: AUTH_CONTEXT must be optional (default null) because it's not registered until Phase
  4
- **TEMPORARY FALLBACK (Phase 3-4)**: Constructor also injects GraphQL CONTEXT to access
  `currentUser.userId` as fallback businessId during legacy auth period
- **Benefits of Built-In Fallback**:
  - Providers can migrate directly to `TenantAwareDBClient` (no intermediate workaround step)
  - Single point of change for cleanup (remove fallback from TenantAwareDBClient only)
  - Phase 4.8 cleanup simplified (no provider updates needed)

**3. Write Tests** (Provider registration and injection):

```typescript
// packages/server/src/modules/app-providers/__tests__/tenant-db-client-integration.test.ts
import { describe, it, expect } from 'vitest'
import { Injectable, Scope } from 'graphql-modules'
import { TenantAwareDBClient } from '../tenant-db-client.js'

describe('TenantAwareDBClient DI Integration', () => {
  it('should be injectable into providers', async () => {
    // Create test provider that injects TenantAwareDBClient
    @Injectable({ scope: Scope.Operation })
    class TestProvider {
      constructor(private db: TenantAwareDBClient) {}
      getDb() {
        return this.db
      }
    }

    // Verify injection works
    // Verify instance is Operation-scoped (new instance per request)
  })

  it('should throw error when auth context is null', async () => {
    // Verify TenantAwareDBClient throws descriptive error
    // when query() is called without auth context
  })
})
```

**4. Document Usage Pattern** (Add JSDoc to TenantAwareDBClient):

```typescript
/**
 * TenantAwareDBClient enforces Row-Level Security (RLS) by setting PostgreSQL
 * session variables for every database transaction.
 *
 * **Usage:**
 * Inject into Operation-scoped providers via constructor DI:
 *
 * @example
 * @Injectable({ scope: Scope.Operation })
 * class BusinessesProvider {
 *   constructor(private db: TenantAwareDBClient) {}
 *
 *   async getBusinesses() {
 *     return this.db.query('SELECT * FROM businesses')
 *   }
 * }
 *
 * **DO NOT** access from Yoga context - use DI injection instead.
 *
 * @throws {GraphQLError} UNAUTHENTICATED if auth context is null
 */
@Injectable({ scope: Scope.Operation })
export class TenantAwareDBClient {
  // ... implementation
}
```

EXPECTED OUTPUT:

- **GraphQL Modules Provider**: TenantAwareDBClient registered in `modules-app.ts` providers array
- **DI Integration Tests**: Verify TenantAwareDBClient can be injected into providers
- **JSDoc Documentation**: Clear usage pattern documented in TenantAwareDBClient class
- **NO MODULE MIGRATION**: All providers still use `DBProvider` or `context.pool` (unchanged)
- **Server Starts**: No errors, existing functionality unaffected
- **All Tests Passing**: Existing tests still work (no functional changes)

INTEGRATION: This completes the infrastructure setup for database access layer using pure GraphQL
Modules dependency injection:

- **GraphQL Modules Providers**: `DBProvider`, `TenantAwareDBClient` in `modules-app.ts`
- **Dependency Injection**: TenantAwareDBClient injected into providers via constructor
- **Resolver Pattern**: Resolvers → Providers → TenantAwareDBClient (clean separation)
- **No Yoga Context Extension**: Pure DI approach, no bridging between Yoga and Modules

**IMPORTANT NOTES**: TEMPORARY Fallback Built-In\*\*: TenantAwareDBClient has built-in fallback to
`context.currentUser.userId` (legacy auth) during Phase 3-4 transition. This enables:

- **Direct provider migration** to TenantAwareDBClient in Phase 3 (no intermediate workaround)
- **Simplified Phase 4.8 cleanup** (remove fallback from one file, not dozens of providers)
- **Forward compatibility** (providers already use final pattern)

6. **Auth Dependency**: During Phase 3-4, TenantAwareDBClient uses legacy auth
   (`context.currentUser`). After Phase 4.7 (Auth0 activation), it uses AuthContext.
7. **No Shared State**: Each GraphQL operation gets its own `db` instance with isolated transaction
8. **Non-Breaking Change**: TenantAwareDBClient registered but unused, providers still use old
   patterns
9. **AUTH_CONTEXT Not Yet Registered**: AUTH_CONTEXT is only a token at this stage - provider
   registered in Phase 4. TenantAwareDBClient uses default null value.
10. **Auth Dependency**: TenantAwareDBClient won't function correctly until AuthContext is populated
    (happens in Phase 4 after Auth0 activation)
11. **No Context Extension**: Unlike typical patterns, we use pure DI - cleaner and more testable

NEXT STEPS:

- Prompt 2.7: Refactor AdminContext from plugin to provider (for proper DI)
- Prompt 2.8: Cache isolation audit (ensure tenant safety)
- Phase 3: Enable RLS policies on database tables
- **Phase 4**: Activate Auth0 authentication (AuthContext becomes populated)
- **Prompt 4.7**: Migrate providers to inject TenantAwareDBClient instead of DBProvider (AFTER Auth0
  activation)

``

---

### Prompt 2.7: AdminContext Provider (Preparatory - Plugin Remains Active)

``

CONTEXT: The application has BOTH:

1. **`adminContextPlugin`** - Loads admin context into Yoga context (currently active)
2. **`AdminContextProvider`** - Existing Singleton provider at
   `packages/server/src/modules/admin-context/providers/admin-context.provider.ts`

The existing `AdminContextProvider` has critical issues:

- **Scope.Singleton with instance-level cache** - Cache shared across ALL requests (tenant leakage
  risk)
- **Uses DBProvider directly** - **Will need TenantAwareDBClient in Phase 4** for RLS enforcement
- **No AUTH_CONTEXT integration** - **Required for Phase 4**

**Architecture Decision** (from spec.md Section 3.3.1): Refactor AdminContextProvider to
Operation-scoped with proper DI integration.

**CRITICAL**: This is PREPARATORY work. Refactor `AdminContextProvider` but:

- **Keep using DBProvider** (TenantAwareDBClient requires AUTH_CONTEXT, not available until Phase 4)
- **DO NOT remove `adminContextPlugin` yet** - Existing users rely on it
- **The full DI switch happens in Phase 4** after Auth0 is active

TASK: Refactor existing AdminContextProvider to use Operation scope and remove shared cache (keep
using DBProvider - TenantAwareDBClient switch happens in Phase 4.8).

REQUIREMENTS:

1. **Refactor existing**
   `packages/server/src/modules/admin-context/providers/admin-context.provider.ts`:

   **Current implementation issues:**
   - `@Injectable({ scope: Scope.Singleton, global: true })` - shared across all requests
   - Uses `DBProvider` directly - bypasses RLS
   - DataLoader cache is instance-level - cross-tenant leakage risk
   - No integration with AUTH_CONTEXT

   **Required changes:**

   a. **Change scope from Singleton to Operation**:

   ```typescript
   // BEFORE:
   @Injectable({
     scope: Scope.Singleton,
     global: true
   })
   export class AdminContextProvider {
     cache = getCacheInstance({ stdTTL: 60 * 5 }) // SHARED ACROSS ALL REQUESTS!
     // ...
   }

   // AFTER:
   @Injectable({ scope: Scope.Operation }) // Request-scoped
   export class AdminContextProvider {
     private cachedContext: IGetAdminContextsQuery | null = null // Per-request cache
     // ...
   }
   ```

   b. **Keep using DBProvider** (TenantAwareDBClient requires AUTH_CONTEXT, not available yet):

   ```typescript
   import { DBProvider } from '../../app-providers/db.provider.js'

   constructor(
     private dbProvider: DBProvider // Keep DBProvider for now
   ) {}

   async getAdminContext(): Promise<IGetAdminContextsQuery | null> {
     if (this.cachedContext !== null) {
       return this.cachedContext; // Safe per-request cache
     }

     // Use DBProvider directly - RLS not enforced yet
     // Phase 4.8 will switch to TenantAwareDBClient
     const contexts = await getAdminContexts.run(
       { ownerIds: [/* businessId from current auth */] },
       this.dbProvider // Still using DBProvider
     );

     this.cachedContext = contexts[0] || null;
     return this.cachedContext;
   }
   ```

   **Note**: The current implementation uses `owner_id` from `context.currentUser`
   (plugin-provided). Keep this pattern for now. Phase 4.8 will refactor to use AUTH_CONTEXT.

   c. **Remove DataLoader** (Operation scope makes it unnecessary):

   ```typescript
   // REMOVE:
   public getAdminContextLoader = new DataLoader(
     (ids: readonly string[]) => this.batchAdminContextByID(ids),
     { cacheKeyFn: id => `admin-context-${id}`, cacheMap: this.cache }
   );

   // DataLoader only makes sense for Singleton scope
   // Operation scope = one instance per request, simple cache is sufficient
   ```

   d. **Keep updateAdminContext method** (still uses DBProvider):

   ```typescript
   public async updateAdminContext(params: IUpdateAdminContextParams) {
     this.cachedContext = null; // Clear request cache
     return updateAdminContext.run(params, this.dbProvider); // Still using DBProvider
   }
   ```

2. **Create backup of existing implementation** (for rollback):

   ```bash
   cp packages/server/src/modules/admin-context/providers/admin-context.provider.ts \
     packages/server/src/modules/admin-context/providers/admin-context.provider.backup.ts
   ```

   - Keep existing `adminContextPlugin` active

- Provider will be registered in Phase 4, Prompt 4.9 (AdminContext Switch)
- This ensures existing admin context functionality continues working

3. **DO NOT update resolvers yet**:
   - Resolvers continue using `context.adminContext` from plugin
   - Provider injection will happen in Phase 4 after Auth0 activation

4. **DO NOT remove `adminContextPlugin` from `index.ts`**:
   - Plugin must remain active for existing users

- Plugin removal happens in Phase 4, Prompt 4.9

5. **DO NOT delete `admin-context-plugin.ts`**:
   - File stays until Phase 4 cutover

6. **Create backup of existing implementation** (for rollback):

   ```bash
   cp packages/server/src/modules/admin-context/providers/admin-context.provider.ts \
     packages/server/src/modules/admin-context/providers/admin-context.provider.backup.ts
   ```

7. **DO NOT register provider in `modules-app.ts` yet**:
   - Keep existing `adminContextPlugin` active

- Provider will be registered in Phase 4, Prompt 4.9 (AdminContext Switch)
- This ensures existing admin context functionality continues working

9. **DO NOT update resolvers yet**:
   - Resolvers continue using `context.adminContext` from plugin
   - Provider injection will happen in Phase 4 after Auth0 activation

10. **DO NOT remove `adminContextPlugin` from `index.ts`**:
    - Plugin must remain active for existing users
    - Plugin removal happens in Phase 4, Prompt 4.9

11. Write tests (isolated provider tests **without** AUTH_CONTEXT):

    Create `packages/server/src/modules/admin-context/__tests__/admin-context-v2.provider.test.ts`:
    - AdminContext loads correctly (with mock DBProvider, not TenantAwareDBClient)
    - Cache works within single request (multiple getAdminContext() calls return cached value)
    - Mock verifies DBProvider.query() called
    - updateAdminContext() clears cache and uses DBProvider
    - **No AUTH_CONTEXT tests** (not available until Phase 4)

BENEFITS (when fully activated in Phase 4.8):

- ✅ Request-scoped caching (no cross-tenant leakage risk) - **ACHIEVED NOW**
- ✅ No DataLoader complexity for Operation scope - **ACHIEVED NOW**
- ⏳ Proper DI integration with AUTH_CONTEXT - **Phase 4.8**
- ⏳ Direct provider injection for admin context - **Phase 4.8**
- ⏳ Automatically uses TenantAwareDBClient (RLS enforced) - **Phase 4.8**

EXPECTED OUTPUT:

- Refactored: `packages/server/src/modules/admin-context/providers/admin-context.provider.ts`
  - Changed from `Scope.Singleton` to `Scope.Operation`
  - Removed global cache (getCacheInstance)
  - Removed DataLoader (unnecessary for Operation scope)
  - **Still uses DBProvider** (TenantAwareDBClient requires AUTH_CONTEXT, not available yet)
  - Added request-scoped cache (private cachedContext)
- Backup: `packages/server/src/modules/admin-context/providers/admin-context.provider.backup.ts`
- Tests: `packages/server/src/modules/admin-context/__tests__/admin-context-v2.provider.test.ts`
- **`modules-app.ts` UNCHANGED** (refactored provider not registered yet)
- **`index.ts` UNCHANGED** (plugin still active)
- **`admin-context-plugin.ts` UNCHANGED** (not deleted yet)
- **Resolvers UNCHANGED** (still use plugin-provided context.adminContext)
- All new tests passing (isolated provider tests with DBProvider mocks)
- **Server functional** (no AUTH_CONTEXT dependency)

**CRITICAL**: AdminContextProvider still uses DBProvider (not TenantAwareDBClient). Phase 4.9 will:

1. Switch from DBProvider to TenantAwareDBClient
2. Add AuthContextProvider direct injection
3. Register provider in modules-app.ts
4. Remove adminContextPlugin

INTEGRATION:

- AdminContextProvider refactored to Operation scope (cache isolation fixed)
- **Still uses DBProvider** (TenantAwareDBClient switch happens in Phase 4.8)
- **adminContextPlugin remains active** (existing users unaffected)
- Provider registered in Phase 4, Prompt 4.9 (after Auth0 activation)
- Resolvers migrated in Phase 4, Prompt 4.9
- Plugin removed in Phase 4, Prompt 4.9

VALIDATION:

- AdminContextProvider tests pass (with mock DBProvider)
- **Existing admin context functionality unchanged**
- **Server starts normally**
- **Current users can access admin features**
- **No AUTH_CONTEXT dependency** (server functional)
- No breaking changes

RISK: Very Low (scope change only, keeps DBProvider, server stays functional)

``

---

### Prompt 2.8: Cache Isolation Audit

``

CONTEXT: Singleton providers with instance-level caches can leak data between tenants if cache keys
don't include tenant context. This is a CRITICAL security vulnerability.

**From spec.md Section 3.2.1.1**: All providers caching tenant-specific data must either:

1. Use `Scope.Operation` (cache automatically isolated per request), OR
2. Use tenant-prefixed cache keys in Singleton providers

TASK: Audit all providers for cache isolation vulnerabilities and fix them.

REQUIREMENTS:

1. Run audit search across codebase:

```bash
# Find all providers with caches
rg "@Injectable.*Singleton" -A 30 | grep -E "(cache|Cache|DataLoader)"

# Find all DataLoader usages
rg "new DataLoader" packages/server/src
```

2. **Known Providers to Audit** (from spec.md):
   - `packages/server/src/modules/financial-entities/providers/businesses.provider.ts`
   - `packages/server/src/modules/financial-entities/providers/financial-entities.provider.ts`
   - Any provider with `getCacheInstance()` or similar
   - Any provider with `DataLoader`

3. For each provider with cache:

   **Option A - Convert to Operation Scope** (Recommended for auth/tenant data):

   ```typescript
   // BEFORE: Singleton with global cache (UNSAFE)
   @Injectable({ scope: Scope.Singleton })
   export class BusinessesProvider {
     cache = getCacheInstance({ stdTTL: 60 * 5 }) // Shared across all requests!

     async getBusiness(id: string) {
       return this.cache.wrap(`business:${id}`, () => this.db.query(...))
     }
   }

   // AFTER: Operation-scoped with request-isolated cache (SAFE)
   @Injectable({ scope: Scope.Operation })
   export class BusinessesProvider {
     cache = getCacheInstance({ stdTTL: 60 * 5 }) // One cache per request

     constructor(
       @Inject(AUTH_CONTEXT) private authContext: AuthContext,
       private db: TenantAwareDBClient
     ) {}

     async getBusiness(id: string) {
       // Cache isolated per request automatically
       return this.cache.wrap(`business:${id}`, () => this.db.query(...))
     }
   }
   ```

   **Option B - Tenant-Prefixed Cache Keys** (for performance-critical singletons):

   ```typescript
   @Injectable({ scope: Scope.Singleton })
   export class BusinessesProvider {
     cache = getCacheInstance({ stdTTL: 60 * 5 })

     async getBusiness(id: string, businessId: string) {
       // Tenant prefix prevents cross-tenant access
       return this.cache.wrap(`tenant:${businessId}:business:${id}`, () =>
         this.db.query(...)
       )
     }
   }
   ```

4. **DataLoader Pattern** (MUST be Operation-scoped):

   ```typescript
   // CORRECT: Provider creates DataLoader per request
   @Injectable({ scope: Scope.Operation })
   export class ChargesProvider {
     private chargeLoader = new DataLoader((ids: string[]) => this.batchLoadCharges(ids))

     async getCharge(id: string) {
       return this.chargeLoader.load(id)
     }
   }
   ```

5. Create integration test for cache isolation:

   ```typescript
   // packages/server/src/modules/__tests__/cache-isolation.integration.test.ts
   import { describe, it, expect } from 'vitest'
   import { createTestContext } from '../test-utils'

   describe('Cache Isolation', () => {
     it('should not leak data between tenants', async () => {
       // Request 1: Business A
       const contextA = createTestContext({ businessId: 'business-a' })
       const resultA = await contextA.injector.get(BusinessesProvider).getBusiness('business-a')

       // Request 2: Business B (different request context)
       const contextB = createTestContext({ businessId: 'business-b' })
       const resultB = await contextB.injector.get(BusinessesProvider).getBusiness('business-b')

       // Verify isolation
       expect(resultA.id).toBe('business-a')
       expect(resultB.id).toBe('business-b')

       // Attempt to access Business A's data from Business B context
       await expect(
         contextB.injector.get(BusinessesProvider).getBusiness('business-a')
       ).rejects.toThrow() // RLS should block this
     })
   })
   ```

6. Document safe patterns in `docs/architecture/provider-cache-patterns.md`:
   - When to use Operation vs Singleton scope
   - Cache key prefixing examples
   - DataLoader best practices
   - Testing cache isolation

EXPECTED OUTPUT:

- Audit report: List of all providers with caches and their fix status
- Updated: All providers with cache isolation fixes
- New: `docs/architecture/provider-cache-patterns.md`
- Tests: `packages/server/src/modules/__tests__/cache-isolation.integration.test.ts`
- All tests passing
- No cross-tenant cache leakage

VALIDATION:

- All singleton providers with caches use tenant-prefixed keys
- All auth/tenant providers use Operation scope
- Integration tests verify no cross-tenant leakage
- DataLoaders instantiated per request

RISK: High (security-critical, requires careful audit)

CRITICAL: This MUST be completed before production deployment. Cache leakage can expose sensitive
data across tenants.

``

---

### Prompt 2.9: Create RLS Context Plugin (CRITICAL - Enables Phase 3)

``

CONTEXT: In Phase 3, we'll enable Row-Level Security (RLS) on database tables. RLS policies require
`app.current_business_id` to be set via `SET LOCAL` in PostgreSQL. However, TenantAwareDBClient
won't be used by providers until Phase 4.8 (after Auth0 activation). We need to bridge this gap.

**CRITICAL**: Without this step, enabling RLS in Phase 3 would BLOCK ALL QUERIES with "No business
context set - authentication required" error.

**Architecture Analysis**:

Current setup (reviewed from `auth-plugin.ts`, `admin-context-plugin.ts`, `index.ts`):

- **GraphQL Yoga** server with **GraphQL Modules** for DI
- **authPlugin()** uses `@envelop/generic-auth` to resolve user and add `currentUser` to context
  - `currentUser.userId` is actually the **business ID** (from `legacy_business_users.id`)
- **adminContextPlugin()** uses `useExtendContext` to fetch admin config and add `adminContext`
- Queries currently execute directly against `context.pool` (no transaction wrapper)
- `SET LOCAL` only works within a transaction

**Why We Need This**:

- Phase 3.2 enables RLS on `charges` table
- Phase 4.8 providers migrate to TenantAwareDBClient (which sets RLS context)
- **Gap**: 5+ prompts where RLS enabled but no RLS context set
- **Solution**: Temporary plugin that creates per-request transaction with `SET LOCAL`

**Implementation Strategy**: Create a dedicated RLS context plugin that uses Envelop's execution
lifecycle hooks to wrap each GraphQL operation in a transaction with RLS variables set.

TASK: Create a new RLS context plugin that sets PostgreSQL session variables for Row-Level Security
during the Phase 3-4 transition period.

REQUIREMENTS:

1. **Create new plugin**: `packages/server/src/plugins/rls-context-plugin.ts`

   ```typescript
   // TEMPORARY PLUGIN - Phase 2.9 to Phase 4.8
   // Purpose: Set RLS context during transition period
   // Removal: Phase 4.8 when providers migrate to TenantAwareDBClient
   import { Plugin } from '@envelop/types'
   import type { PoolClient } from 'pg'
   import type { AccounterContext } from '../shared/types/index.js'

   /**
    * RLS Context Plugin - TEMPORARY (Phase 2.9 → 4.8)
    *
    * Sets PostgreSQL session variables (app.current_business_id, app.current_user_id)
    * for Row-Level Security policies during the Phase 3-4 transition period.
    *
    * Architecture:
    * - Runs after authPlugin and adminContextPlugin (depends on currentUser in context)
    * - Creates per-request transaction with SET LOCAL variables
    * - Provides transaction client in context for providers to use
    * - Commits/rollbacks transaction at request end
    *
    * Migration Path:
    * - Phase 2.9: Plugin created and registered
    * - Phase 3: RLS enabled on tables (uses app.current_business_id from this plugin)
    * - Phase 4.1-4.7: Auth0 migration (plugin continues to work)
    * - Phase 4.8: Providers migrate to TenantAwareDBClient, this plugin removed
    *
    * @deprecated Will be removed in Phase 4.8 - do not use for new code
    */
   export const rlsContextPlugin = (): Plugin<AccounterContext> => {
     return {
       onExecute({ args }) {
         const context = args.contextValue
         let client: PoolClient | null = null

         return {
           async onExecuteStart() {
             // Only set RLS context if user is authenticated
             // currentUser.userId is the business ID (legacy auth uses business table)
             if (context.currentUser?.userId) {
               try {
                 // Get dedicated connection from pool
                 client = await context.pool.connect()

                 // Start transaction and set LOCAL variables
                 await client.query('BEGIN')
                 await client.query('SET LOCAL app.current_business_id = $1', [
                   context.currentUser.userId
                 ])
                 // Note: app.current_user_id not needed yet (no user-level RLS in Phase 3)
                 // Can be added in future if needed

                 // Add transaction client to context for providers
                 // Providers should use: const client = context.rlsClient || context.pool
                 context.rlsClient = client
               } catch (error) {
                 // Cleanup on error
                 if (client) {
                   await client.query('ROLLBACK').catch(() => {})
                   client.release()
                   client = null
                 }
                 throw error
               }
             }
           },

           async onExecuteDone() {
             if (client) {
               try {
                 await client.query('COMMIT')
               } finally {
                 client.release()
               }
             }
           },

           async onExecuteError() {
             if (client) {
               try {
                 await client.query('ROLLBACK')
               } finally {
                 client.release()
               }
             }
           }
         }
       }
     }
   }
   ```

2. **Update AccounterContext type** to include rlsClient:

   ```typescript
   // packages/server/src/shared/types/index.ts (or wherever AccounterContext is defined)
   import type { PoolClient } from 'pg'

   export type AccounterContext = {
     env: Environment
     pool: pg.Pool
     currentUser?: UserType
     adminContext?: AdminContext
     // TEMPORARY (Phase 2.9 → 4.8): Transaction client with RLS context set
     rlsClient?: PoolClient
   }
   ```

3. **Register plugin in server** (after authPlugin and adminContextPlugin):

   ```typescript
   // packages/server/src/index.ts
   import { rlsContextPlugin } from './plugins/rls-context-plugin.js'

   const yoga = createYoga({
     plugins: [
       authPlugin(), // 1. Adds currentUser to context       adminContextPlugin(), // 2. Adds adminContext to context
       rlsContextPlugin(), // 3. TEMPORARY: Sets RLS context (Phase 2.9 → 4.8)
       useGraphQLModules(application),
       useDeferStream(),
       useHive({
         enabled: !!env.hive,
         token: env.hive?.hiveToken ?? '',
         usage: !!env.hive
       })
     ],
     context: yogaContext => ({
       ...yogaContext,
       env,
       pool
     })
   })
   ```

4. **Create integration tests**:

   ```typescript
   // packages/server/src/plugins/__tests__/rls-context-plugin.test.ts
   import { describe, it, expect, beforeAll, afterAll } from 'vitest'
   import { createYoga } from 'graphql-yoga'
   import pg from 'pg'
   import { rlsContextPlugin } from '../rls-context-plugin.js'

   describe('RLS Context Plugin (Phase 2.9 Temporary Bridge)', () => {
     let pool: pg.Pool
     let yoga: ReturnType<typeof createYoga>

     beforeAll(async () => {
       pool = new pg.Pool({
         /* test config */
       })

       yoga = createYoga({
         schema: /* test schema */,
         plugins: [rlsContextPlugin()],
         context: () => ({
           pool,
           currentUser: { userId: 'test-business-123' }
         })
       })
     })

     afterAll(async () => {
       await pool.end()
     })

     it('should set app.current_business_id when user authenticated', async () => {
       const response = await yoga.fetch('http://yoga/graphql', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({
           query: `
             query TestRLSContext {
               # Query that uses context.rlsClient
               __typename
             }
           `
         })
       })

       expect(response.status).toBe(200)

       // Verify RLS variable was set (check via test query)
       const client = await pool.connect()
       try {
         // In a real test, this would be set during the request
         // Here we're just verifying the plugin creates transactions correctly
         await client.query('BEGIN')
         await client.query('SET LOCAL app.current_business_id = $1', ['test-business-123'])
         const result = await client.query(
           "SELECT current_setting('app.current_business_id', true) as business_id"
         )
         expect(result.rows[0].business_id).toBe('test-business-123')
         await client.query('COMMIT')
       } finally {
         client.release()
       }
     })

     it('should not set RLS context when user not authenticated', async () => {
       const yogaNoAuth = createYoga({
         schema: /* test schema */,
         plugins: [rlsContextPlugin()],
         context: () => ({ pool }) // No currentUser
       })

       const response = await yogaNoAuth.fetch('http://yoga/graphql', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ query: '{ __typename }' })
       })

       expect(response.status).toBe(200)
       // No transaction should be created (no currentUser)
     })

     it('should commit transaction on successful execution', async () => {
       // Test that transactions are properly committed
       // This would require inspecting pool connection state
       // or using a test query that verifies transaction lifecycle
     })

     it('should rollback transaction on execution error', async () => {
       // Test that transactions are rolled back on errors
       // This would require a schema that can throw errors
       // and verify the rollback happened
     })
   })
   ```

5. **Document usage pattern for providers** (during Phase 3-4):

   ```typescript
   // Example provider update for Phase 3-4 transition
   // packages/server/src/modules/charges/providers/charges.provider.ts

   export class ChargesProvider {
     async getCharges(businessId: string, context: AccounterContext) {
       // TEMPORARY (Phase 2.9 → 4.8): Use RLS client if available
       // Phase 4.8: Will migrate to TenantAwareDBClient injection
       const client = context.rlsClient || context.pool

       return client.query(`SELECT * FROM accounter_schema.charges WHERE owner_id = $1`, [
         businessId
       ])
     }
   }
   ```

   **Note**: Most providers won't need immediate updates in Phase 2.9. The RLS client is available
   in context but not required to be used until Phase 3 (when RLS is enabled). Providers can
   continue using `context.pool` until they need RLS protection.

6. **Add removal documentation**:

   ```markdown
   <!-- In code comments and migration docs -->

   ## Phase 2.9 RLS Context Plugin - TEMPORARY CODE

   **Purpose**: Set RLS context during Phase 3-4 transition period

   **Active Period**: Phase 2.9 (creation) → Phase 4.8 (removal)

   **Why Needed**:

   - Phase 3.2: RLS enabled on tables (requires app.current_business_id)
   - Phase 4.8: TenantAwareDBClient activated (sets RLS context properly)
   - Gap: Need RLS context before TenantAwareDBClient ready

   **Removal Checklist** (Phase 4.8):

   - [ ] Remove `rlsContextPlugin()` from plugins array in index.ts
   - [ ] Remove `rlsClient?: PoolClient` from AccounterContext type
   - [ ] Remove `packages/server/src/plugins/rls-context-plugin.ts`
   - [ ] Verify no provider code references `context.rlsClient`
   - [ ] Verify `rg "rlsClient|rls-context-plugin" packages/server/src` returns no matches
   ```

EXPECTED OUTPUT:

- New file: `packages/server/src/plugins/rls-context-plugin.ts` (well-documented as temporary)
- Updated: `packages/server/src/shared/types/index.ts` (AccounterContext with rlsClient)
- Updated: `packages/server/src/index.ts` (plugin registered)
- Tests: `packages/server/src/plugins/__tests__/rls-context-plugin.test.ts`
- Documentation: Removal plan clearly documented in code comments
- All tests passing
- **System remains operative**: Existing queries continue to work (plugin doesn't break anything)

INTEGRATION: This enables:

- **Phase 3**: RLS can be safely enabled on tables (`app.current_business_id` will be set via
  rlsClient transaction)
- **Phase 4.1-4.7**: Auth0 migration proceeds with RLS enforced (plugin continues working with
  legacy auth)
- **Phase 4.8**: Providers migrate to TenantAwareDBClient, plugin removed

VALIDATION:

- Server starts without errors
- Authenticated requests create transaction with `SET LOCAL app.current_business_id`
- `context.rlsClient` available in GraphQL resolvers/providers
- Unauthenticated requests don't create RLS transaction (no crash)
- Integration tests verify transaction lifecycle (BEGIN → SET LOCAL → COMMIT/ROLLBACK)
- No breaking changes to existing functionality

ARCHITECTURAL RATIONALE:

**Why a dedicated plugin instead of modifying authPlugin or adminContextPlugin?**

1. **Separation of Concerns**: Auth plugin handles authentication, admin context plugin handles
   config, RLS plugin handles database transaction lifecycle
2. **Clear Lifecycle**: Envelop's `onExecute` hooks provide explicit request boundaries for
   transaction management (BEGIN at start, COMMIT/ROLLBACK at end)
3. **Easy Removal**: Dedicated plugin can be cleanly removed in Phase 4.8 without touching auth code
4. **Explicit Dependency**: Plugin runs AFTER authPlugin (depends on `currentUser` in context)
5. **GraphQL Modules Compatible**: Plugin extends Yoga context before Modules DI processes requests

**Why use onExecute hook instead of useExtendContext?**

1. **Transaction Lifecycle**: `useExtendContext` runs once to extend context, but we need to wrap
   the entire GraphQL operation execution in BEGIN/COMMIT
2. **Error Handling**: `onExecute` provides `onExecuteDone` and `onExecuteError` hooks for proper
   commit/rollback
3. **Request Scope**: Ensures one transaction per GraphQL operation, not per context creation

**Why rlsClient in context instead of replacing pool?**

1. **Non-Breaking**: Existing code using `context.pool` continues to work
2. **Opt-In**: Providers can choose when to use RLS client (important during gradual migration)
3. **Clear Intent**: `context.rlsClient` signals "this query needs RLS context"
4. **Temporary**: Easy to grep and remove all `rlsClient` references in Phase 4.8

RISK: **Low** (additive change, doesn't modify existing auth or query patterns)

**CRITICAL**: This prompt MUST be completed before Prompt 3.2 (Enable RLS). Without it, RLS
enablement will break the entire system.

``

---

## Phase 3: Row-Level Security

### Prompt 3.1: RLS Helper Function

``

CONTEXT: The TenantAwareDBClient sets PostgreSQL session variables (app.current_business_id, etc.)
for every request. Now we need to create a SQL function that RLS policies can use to read these
variables and enforce tenant isolation.

TASK: Create a PostgreSQL function that retrieves the current business context from session
variables.

REQUIREMENTS:

1. Create migration file:
   `packages/migrations/src/YYYY-MM-DDTHH-MM-SS.create-rls-helper-function.sql`

2. Create function:

   ```sql
   CREATE OR REPLACE FUNCTION accounter_schema.get_current_business_id()
   RETURNS UUID
   LANGUAGE plpgsql
   STABLE
   SECURITY DEFINER
   AS $$
   DECLARE
     v_business_id UUID;
   BEGIN
     v_business_id := current_setting('app.current_business_id', true)::uuid;
     IF v_business_id IS NULL THEN
       RAISE EXCEPTION 'No business context set - authentication required';
     END IF;
     RETURN v_business_id;
   END;
   $$;
   ```

3. Add companion functions:
   - get_current_user_id() - returns UUID from app.current_user_id (nullable for API keys)
   - get_current_auth_type() - returns TEXT from app.auth_type

4. Add comments explaining:
   - STABLE: function result won't change within transaction
   - SECURITY DEFINER: runs with creator privileges (can read session variables)
   - Why it throws exception if context not set

5. Write integration tests:
   - Function returns business_id when variable is set
   - Function raises exception when variable not set
   - Function works inside RLS policies (test with simple policy)
   - SECURITY DEFINER allows restricted users to call it

EXPECTED OUTPUT:

- Migration: `packages/migrations/src/YYYY-MM-DDTHH-MM-SS.create-rls-helper-function.sql`
- Tests: `packages/migrations/src/__tests__/rls-helper-function.test.ts`
- All tests passing

INTEGRATION: This function will be used by RLS policies in the next prompts. It's the bridge between
application-level auth and database-level security.

``

---

### Prompt 3.2: Enable RLS on Pilot Table (charges)

``

CONTEXT: The RLS helper function is ready (Prompt 3.1), and the **existing auth plugin now sets
`app.current_business_id`** (Prompt 2.9 - CRITICAL prerequisite). We can safely enable Row-Level
Security on ONE high-value table as a pilot to validate the approach before rolling out to all
tables.

**CRITICAL PREREQUISITE**: Prompt 2.9 MUST be completed first. Without it, enabling RLS will break
all queries with "No business context set" error.

TASK: Enable RLS on the charges table and create a tenant isolation policy.

REQUIREMENTS:

1. Create migration: `packages/migrations/src/YYYY-MM-DDTHH-MM-SS-enable-rls-charges-pilot.sql`

2. Enable RLS:

   ```sql
   ALTER TABLE accounter_schema.charges ENABLE ROW LEVEL SECURITY;
   ```

3. Create policy:

   ```sql
   CREATE POLICY tenant_isolation ON accounter_schema.charges
     FOR ALL
     USING (owner_id = accounter_schema.get_current_business_id())
     WITH CHECK (owner_id = accounter_schema.get_current_business_id());
   ```

4. Add comments:

- FOR ALL: applies to SELECT, INSERT, UPDATE, DELETE
- USING: filter for SELECT and UPDATE
- WITH CHECK: validation for INSERT and UPDATE
- Why owner_id is used (will be replaced with business_id in later migration)

5. Grant superuser bypass (for migrations):

```sql
ALTER TABLE accounter_schema.charges FORCE ROW LEVEL SECURITY;
-- Comment: Even superuser must respect RLS (except in single-user mode)
```

6. Write integration tests:
   - **Prerequisite check**: Verify Prompt 2.9 completed (auth plugin sets RLS context)
   - Setup: Create two test businesses and charges for each
   - Test 1: Authenticate as business A user
     - Query charges → only business A charges returned (RLS enforced via existing auth plugin)
     - Try to INSERT charge for business B → rejected
     - Try to UPDATE business B charge → no rows affected
   - Test 2: Authenticate as business B user
     - Query charges → only business B charges returned
   - Test 3: No authentication → query raises exception
   - Performance test:
     - Measure query time with and without RLS
     - Verify overhead < 10%
     - Check query plan uses index on owner_id
   - **Verify existing auth plugin sets context**:
     ```sql
     -- After authenticated request, verify:
     SELECT current_setting('app.current_business_id', true);
     -- Should return business ID
     ```

EXPECTED OUTPUT:

- Migration file
- Tests: `packages/migrations/src/__tests__/rls-charges-pilot.test.ts`
- All tests passing
- Query plan analysis showing index usage

INTEGRATION: This is the FIRST table with RLS enabled. It validates:

- The RLS enforcement mechanism works
- TenantAwareDBClient sets variables correctly (via TEMPORARY fallback to context.currentUser)
- Performance is acceptable
- Policies written correctly

If successful, we'll roll out to all tables in later prompts.

**PROVIDER MIGRATION NOTE**: Now that RLS is enabled on charges table, providers can migrate
DIRECTLY to `TenantAwareDBClient` (see example: `charges.provider.ts`). TenantAwareDBClient has a
built-in TEMPORARY fallback to `context.currentUser.userId` for Phase 3-4 transition, so no
intermediate workaround step is needed. Providers already use the final pattern - only
TenantAwareDBClient internal implementation needs cleanup in Phase 4.8.

**Migration Pattern** (optional for Phase 3, recommended for Phase 4):

```typescript
// Example: packages/server/src/modules/charges/providers/charges.provider.ts
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js'

@Injectable({ scope: Scope.Operation, global: true })
export class ChargesProvider {
  constructor(private db: TenantAwareDBClient) {} // Direct injection - final pattern

  async getCharges(params) {
    return getChargesByIds.run(params, this.db) // RLS enforced automatically
  }
}
```

This pattern requires NO future updates - Phase 4.8 cleanup only touches TenantAwareDBClient
internals.

ROLLBACK PLAN: If production issues occur, run rollback migration to disable RLS on charges.

``

---

### Prompt 3.3: Add owner_id Columns (Nullable)

``

CONTEXT: The RLS pilot on charges was successful using the owner_id column. Many tables already have
owner_id (charges, financial_entities, ledger_records, dividends, business_tax_category_match), but
many others don't. Tables with existing business_id columns often use them for different purposes
(counterparty references in transactions, etc.), so we need to add a separate owner_id column for
RLS. This is a multi-phase migration to avoid downtime.

TASK: Add owner_id column to tenant tables that don't already have it (Phase 1 of 4 - Nullable).

REQUIREMENTS:

1. Create migration: `packages/migrations/src/2026-02-13T10-00-00.add-owner-id-nullable.ts`

2. Add owner_id to tables that don't already have it (from spec section 3.2.2):
   - Use pattern:
     `ALTER TABLE accounter_schema.{table_name} ADD COLUMN IF NOT EXISTS owner_id UUID;`
   - **Skip tables that already have owner_id**: charges, financial_entities, ledger_records,
     dividends, business_tax_category_match, dynamic_report_templates, user_context
   - **Add owner_id to tables that need it** (partial list, see spec for complete):
     - documents
     - transactions (note: has business_id for counterparty, add separate owner_id)
     - salaries
     - business_trips
     - business_trips_transactions
     - employees
     - tags
     - ...etc (see spec section 3.2.2 for full list)

3. Add comments:
   - Explain this is phase 1 (nullable)
   - Note that tables already having owner_id are skipped
   - Reference backfill job (phase 2)
   - Will be made NOT NULL in phase 3

4. Lock strategy:
   - Each ALTER TABLE acquires ACCESS EXCLUSIVE lock briefly (< 1 second)
   - Run on low-traffic tables first to test
   - Monitor lock waits during deployment

EXPECTED OUTPUT:

- Migration file with ~30-35 ALTER TABLE ADD COLUMN IF NOT EXISTS statements (only for tables
  needing owner_id)
- Deployment notes: Expected downtime < 10 seconds total
- Verification step showing existing owner_id columns unchanged

INTEGRATION: This prepares for:

- Phase 2: Backfill owner_id (next prompt)
- Phase 3: Make NOT NULL
- Phase 4: Add indexes and foreign keys
- Phase 5: Roll out RLS policies to all tables (using owner_id)

``

---

### Prompt 3.4: Backfill owner_id Values

``

CONTEXT: All tenant tables now have an owner_id column (either pre-existing or newly added). Now we
need to populate the newly added ones using deterministic rules based on foreign key relationships.

TASK: Create a background job script to backfill owner_id columns in batches for tables where it was
newly added.

REQUIREMENTS:

1. Create script: `packages/server/src/scripts/backfill-owner-id.ts`

2. Implement backfill logic per table (from spec section 3.2.2):
   - **Skip tables with pre-existing owner_id**: charges, financial_entities, ledger_records,
     dividends, business_tax_category_match, dynamic_report_templates, user_context (already
     populated)
   - **Backfill tables with newly added owner_id**:
     - documents: `owner_id = (SELECT owner_id FROM charges WHERE id = documents.charge_id)`
     - transactions: `owner_id = (SELECT owner_id FROM charges WHERE id = transactions.charge_id)`
     - salaries:
       `owner_id = (SELECT fe.owner_id FROM financial_entities fe JOIN businesses b ON b.id = fe.id WHERE b.id = salaries.employer)`
     - business_trips: Derive from business_trips_attendees or business_trips_transactions
     - financial_accounts: `owner_id = owner` (column rename or copy from existing `owner` column)
     - employees:
       `owner_id = (SELECT fe.owner_id FROM financial_entities fe JOIN businesses b ON b.id = fe.id WHERE b.id = employees.business_id)`
     - ...etc (see spec section 3.2.2 for complete backfill mapping)

3. Batch processing:
   - Update 10,000 rows at a time
   - Sleep 1 second between batches (avoid blocking production)
   - Log progress every batch:
     - Table name
     - Rows processed
     - Total rows
     - Percentage complete
   - Abort on error (don't skip rows)

4. Validation:
   - After each table:
     ```sql
     SELECT COUNT(*) FROM {table} WHERE owner_id IS NULL;
     ```
   - If count > 0: log warning (may be valid for some tables like financial_entities)
   - Final report:
     - Total rows processed per table
     - Tables fully backfilled
     - Tables with NULL values (expected for some like financial_entities.owner_id)

5. Run as standalone script:
   - Connect using DBProvider (system-level access, bypass RLS)
   - Use transactions for each batch (commit after each 10k)
   - Handle Ctrl+C gracefully (finish current batch first)

6. Write tests:
   - Unit tests: Verify SQL UPDATE logic per table
   - Integration test:
     - Create test data
     - Run backfill
     - Verify business_id populated correctly
     - Verify FK relationships used correctly

EXPECTED OUTPUT:

- Script: `packages/server/src/scripts/backfill-business-id.ts`
- Tests: `packages/server/src/scripts/__tests__/backfill-business-id.test.ts`
- Documentation: How to run script
- All tests passing

INTEGRATION: Run this script AFTER deploying the nullable column migration (Prompt 3.3) and BEFORE
deploying the NOT NULL migration (next prompt).

Estimated runtime: 1-3 hours depending on database size.

MONITORING: Watch for:

- Long-running transactions blocking other queries
- Database CPU/memory usage
- Replication lag (if using replicas)

``

---

### Prompt 3.5: Make owner_id NOT NULL

``

CONTEXT: The backfill job has completed successfully and all newly added owner_id columns are
populated. Now we need to enforce the NOT NULL constraint on tables where it makes sense (not all
tables - some like financial_entities.owner_id should remain nullable for system entities).

TASK: Create a migration to add NOT NULL constraints to owner_id columns (selectively).

REQUIREMENTS:

1. BEFORE running this migration:
   - Manually verify backfill completion for tables that will have NOT NULL:
     ```sql
     -- Run this query for each table that will be NOT NULL
     SELECT '{table_name}' as table_name, COUNT(*) as null_count
     FROM {table_name}
     WHERE owner_id IS NULL;
     ```
   - All null_count values MUST be 0 for tables where NOT NULL will be added

2. Create migration: `packages/migrations/src/2026-02-14T10-00-00.owner-id-not-null.ts`

3. Add NOT NULL constraints to appropriate tables:

   ```sql
   -- Add NOT NULL to tables where all rows must have an owner:
   ALTER TABLE accounter_schema.documents ALTER COLUMN owner_id SET NOT NULL;
   ALTER TABLE accounter_schema.transactions ALTER COLUMN owner_id SET NOT NULL;
   ALTER TABLE accounter_schema.salaries ALTER COLUMN owner_id SET NOT NULL;
   -- ... etc (see spec for full list)

   -- DO NOT add NOT NULL to tables where NULL is valid:
   -- financial_entities (system entities can have NULL owner_id)
   -- ledger_records (may have system-level records)
   -- ... etc
   ```

4. Lock impact:
   - Each ALTER acquires ACCESS EXCLUSIVE lock
   - Lock held while Postgres verifies no NULL values exist
   - Estimated time per table: 1-5 seconds
   - Total estimated downtime: 1-2 minutes

5. Deployment window:
   - Schedule during low-traffic period (e.g., 3-5am)
   - Notify team of maintenance window
   - Have rollback ready

6. Create rollback:

   ```sql
   ALTER TABLE accounter_schema.documents ALTER COLUMN owner_id DROP NOT NULL;
   -- Repeat for tables where constraint was added
   ```

7. Write tests:
   - Verify NOT NULL constraint enforced on appropriate tables
   - Verify nullable tables remain nullable (financial_entities, ledger_records)
   - Attempt to INSERT row with NULL owner_id into NOT NULL table → rejected
   - Attempt to UPDATE owner_id to NULL in NOT NULL table → rejected

EXPECTED OUTPUT:

- Migration file
- Rollback file
- Deployment checklist (verification steps, list of which tables get NOT NULL)
- Tests: `packages/migrations/src/__tests__/owner-id-not-null.test.ts`
- All tests passing

INTEGRATION: After this migration:

- Most tenant tables have owner_id NOT NULL
- Some tables retain nullable owner_id (by design)
- Ready for indexes and foreign keys (next prompt)
- Cannot insert business data without owner_id

``

---

### Prompt 3.6: Add Indexes and Foreign Keys

``

CONTEXT: All tenant tables have owner_id columns (either pre-existing or newly added), with NOT NULL
constraints where appropriate. We need to add indexes for RLS query performance and foreign keys for
referential integrity.

TASK: Create a migration to add indexes and foreign keys to owner_id columns.

REQUIREMENTS:

1. Create migration: `packages/migrations/src/2026-02-15T10-00-00.add-owner-id-indexes.ts`

2. Create indexes CONCURRENTLY (non-blocking):

   ```sql
   CREATE INDEX CONCURRENTLY idx_charges_business_id
   ON accounter_schema.charges(business_id);

   CREATE INDEX CONCURRENTLY idx_documents_business_id
   ON accounter_schema.documents(business_id);

   -- Repeat for all tables
   ```

3. Why CONCURRENTLY:
   - Doesn't block reads or writes
   - Takes longer than regular index creation
   - Can fail partway (need to detect and retry)
   - Estimated time: 2-10 minutes per large table

4. Add foreign keys with NOT VALID (fast, non-blocking):

   ```sql
   ALTER TABLE accounter_schema.documents
   ADD CONSTRAINT fk_documents_owner_id
   FOREIGN KEY (owner_id) REFERENCES accounter_schema.businesses(id)
   NOT VALID;

   ALTER TABLE accounter_schema.transactions
   ADD CONSTRAINT fk_transactions_owner_id
   FOREIGN KEY (owner_id) REFERENCES accounter_schema.businesses(id)
   NOT VALID;

   -- Repeat for all tables (reference businesses table which is a financial_entity)
   ```

5. Validate foreign keys in separate step:

   ```sql
   ALTER TABLE accounter_schema.documents
   VALIDATE CONSTRAINT fk_documents_owner_id;

   ALTER TABLE accounter_schema.transactions
   VALIDATE CONSTRAINT fk_transactions_owner_id;

   -- Repeat for all tables
   ```

6. Why NOT VALID + VALIDATE:
   - NOT VALID: adds constraint without checking existing data (instant)
   - VALIDATE: checks existing data with ShareUpdateExclusiveLock (allows reads/writes)
   - Total downtime: near zero

7. Create rollback:
   - DROP INDEX CONCURRENTLY for each index
   - ALTER TABLE DROP CONSTRAINT for each FK

8. Write tests:
   - Verify all owner_id indexes created
   - Verify indexes used in query plans with RLS (EXPLAIN)
   - Verify FK constraints enforced (cannot set invalid owner_id)
   - Test query performance improvement:
     - Before index: table scan on owner_id filter
     - After index: index scan on owner_id
     - Speedup: > 10x for tenant-filtered queries

EXPECTED OUTPUT:

- Migration file
- Rollback file
- Performance comparison report
- Tests: `packages/migrations/src/__tests__/owner-id-indexes.test.ts`
- All tests passing

INTEGRATION: After this migration:

- RLS policies will use indexed owner_id (fast lookups)
- Cannot delete business if rows reference it via owner_id (FK protection)
- Ready to roll out RLS to all remaining tables (next prompt)

DEPLOYMENT: Can run during business hours (non-blocking). Monitor:

- pg_stat_progress_create_index for progress
- Lock waits (should be minimal)

``

---

### Prompt 3.7: Roll Out RLS to All Tables

``

CONTEXT: All tables now have indexed owner_id columns with foreign keys to businesses. Time to
enable RLS across all tenant tables.

TASK: Enable RLS on all tenant tables using owner_id column with comprehensive policies.

REQUIREMENTS:

1. Create migration: `packages/migrations/src/2026-02-23T09-00-00.enable-rls-all-tables.ts`

2. Enable RLS in batches for safety:

   **Batch 1: Core business tables**

   ```sql
   ALTER TABLE accounter_schema.charges ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.documents ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.transactions ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.ledger_records ENABLE ROW LEVEL SECURITY;
   ```

   **Batch 2: Financial tables**

   ```sql
   ALTER TABLE accounter_schema.salaries ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.financial_accounts ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.financial_entities ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.dividends ENABLE ROW LEVEL SECURITY;
   ```

   **Batch 3: Supporting tables**

   ```sql
   ALTER TABLE accounter_schema.clients ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.employees ENABLE ROW LEVEL SECURITY;
   ALTER TABLE accounter_schema.tags ENABLE ROW LEVEL SECURITY;
   -- ...etc (see spec section 3.2.2 for full list)
   ```

3. Create policies for each table using owner_id:

   **Standard policy (direct owner_id column)**:

   ```sql
   CREATE POLICY tenant_isolation ON accounter_schema.{table}
     FOR ALL
     USING (owner_id = accounter_schema.get_current_business_id())
     WITH CHECK (owner_id = accounter_schema.get_current_business_id());
   ```

   **Example - documents table**:

   ```sql
   CREATE POLICY tenant_isolation ON accounter_schema.documents
     FOR ALL
     USING (owner_id = accounter_schema.get_current_business_id())
     WITH CHECK (owner_id = accounter_schema.get_current_business_id());
   ```

   **Example - transactions table**:

   ```sql
   CREATE POLICY tenant_isolation ON accounter_schema.transactions
     FOR ALL
     USING (owner_id = accounter_schema.get_current_business_id())
     WITH CHECK (owner_id = accounter_schema.get_current_business_id());
   ```

   **Note**: All policies use owner_id column (not business_id). The RLS function
   get_current_business_id() returns the session's business context, which is compared against
   owner_id.

4. Force RLS for all users:

   ```sql
   ALTER TABLE accounter_schema.{table} FORCE ROW LEVEL SECURITY;
   ```

5. Create rollback (disable RLS per table):

   ```sql
   DROP POLICY tenant_isolation ON accounter_schema.{table};
   ALTER TABLE accounter_schema.{table} DISABLE ROW LEVEL SECURITY;
   ```

6. Write comprehensive integration tests:
   - For each table:
     - Create data for business A and B
     - Set context to business A
     - SELECT → only A's data returned
     - INSERT for business B → rejected or filtered
     - UPDATE business B data → 0 rows affected
     - DELETE business B data → 0 rows affected
   - Test JOIN queries:
     - charges JOIN documents → both filtered correctly
     - Verify FK-derived policies work
   - Performance tests:
     - Measure query time with RLS
     - Verify < 20% overhead
     - Check EXPLAIN plans use indexes

7. Deployment strategy:
   - Deploy batch 1, monitor for 24 hours
   - If stable, deploy batch 2, monitor 24 hours
   - If stable, deploy batch 3
   - At each stage: run integration tests in production (read-only)

EXPECTED OUTPUT:

- Migration file (large, ~500 lines)
- Rollback file
- Tests: `packages/migrations/src/__tests__/rls-all-tables.test.ts`
- Test coverage: All tenant tables tested
- Performance report: Overhead per table
- All tests passing

INTEGRATION: This completes the RLS rollout. After this:

- ALL tenant data protected by RLS
- No cross-tenant queries possible
- Database is primary security boundary
- Application auth is UX layer

CRITICAL: This is HIGH RISK. Extensive testing required before production.

ROLLBACK PLAN: Script ready to disable RLS per table if issues found:

```bash
yarn run disable-rls-table -- --table=charges
```

``

---

## Phase 4: Auth0 Integration & GraphQL Context Enrichment (Week 5)

### Architecture Context

**Auth0 Responsibility**: Auth0 manages ALL authentication concerns:

- User credentials (email/password storage, hashing)
- JWT token issuance and signature (RS256 asymmetric signing)
- Universal Login UI (login, signup, password reset, email verification)
- Session management and refresh tokens
- Email verification workflow

**Local System Responsibility**: The server handles authorization and business context:

- JWT signature verification (using Auth0's public JWKS endpoint)
- Mapping Auth0 user IDs to local business/role data
- Permission resolution and RBAC
- API key authentication (independent of Auth0)

**No Self-Hosted Auth**: This system does NOT implement password hashing, user registration, or
login mutations. All authentication is delegated to Auth0.

---

### Prompt 4.1: Environment Configuration for Auth0

``

CONTEXT: The database and RLS are fully configured. Auth0 will handle authentication, but the server
needs configuration to verify Auth0 JWTs and interact with the Auth0 Management API.

TASK: Add Auth0 configuration to server environment and install required dependencies.

REQUIREMENTS:

1. Install `jose` library for Auth0 JWT verification:

   ```bash
   cd packages/server
   yarn add jose
   ```

2. Update `packages/server/src/environment.ts`:

   ```typescript
   import { z } from 'zod'

   const environmentSchema = z.object({
     // ... existing config
     auth0: z.object({
       domain: z.string(), // e.g., 'your-tenant.us.auth0.com'
       audience: z.string(), // API identifier, e.g., 'https://api.accounter.com'
       clientId: z.string(), // M2M application client ID (for Management API)
       clientSecret: z.string(), // M2M application client secret
       managementAudience: z.string() // 'https://your-tenant.us.auth0.com/api/v2/'
     })
   })

   export type Environment = z.infer<typeof environmentSchema>

   export function loadEnvironment(): Environment {
     return environmentSchema.parse({
       auth0: {
         domain: process.env.AUTH0_DOMAIN!,
         audience: process.env.AUTH0_AUDIENCE!,
         clientId: process.env.AUTH0_CLIENT_ID!,
         clientSecret: process.env.AUTH0_CLIENT_SECRET!,
         managementAudience: process.env.AUTH0_MANAGEMENT_AUDIENCE!
       }
     })
   }
   ```

3. Update `packages/server/.env` and `.env.example`:

   ```bash
   # Auth0 Configuration (JWT Verification)
   AUTH0_DOMAIN=your-tenant.us.auth0.com
   AUTH0_AUDIENCE=https://api.accounter.com
   
   # Auth0 Management API (M2M Application)
   AUTH0_CLIENT_ID=your_m2m_client_id
   AUTH0_CLIENT_SECRET=your_m2m_client_secret
   AUTH0_MANAGEMENT_AUDIENCE=https://your-tenant.us.auth0.com/api/v2/
   
   # Note: No JWT secrets needed - Auth0 uses RS256 asymmetric signing
   # Public keys fetched from: https://{domain}/.well-known/jwks.json
   ```

4. Add validation on server startup:

   ```typescript
   // In server entry point
   const env = loadEnvironment()
   console.log(`Auth0 configured: ${env.auth0.domain}`)
   ```

5. Write tests:
   - Environment variables loaded correctly
   - Missing Auth0 config throws error on server start
   - All Auth0 fields validated (non-empty strings)

EXPECTED OUTPUT:

- Updated: `packages/server/src/environment.ts`
- Updated: `packages/server/.env.example`
- Created: `packages/server/.env` (local development, gitignored)
- Package: `jose` installed in `packages/server/package.json`
- Tests: `packages/server/src/__tests__/environment.test.ts`
- All tests passing

INTEGRATION: Environment configuration will be used by:

- AuthContextProvider (JWT verification)
- Auth0ManagementProvider (user pre-registration during invitations)

VALIDATION:

- Environment types compile
- Auth0 config accessible in env object
- Server starts without errors

RISK: Low (configuration only)

**Note**: You'll need to create an Auth0 tenant and configure it (next prompt) to get actual values
for these environment variables.

``

---

### Prompt 4.2: Auth0 Tenant Configuration

``

CONTEXT: Environment configuration is ready. Now you need to configure Auth0 tenant to enable JWT
authentication and Management API access.

**Note**: This prompt involves Auth0 dashboard configuration, not code changes.

TASK: Set up Auth0 tenant, application, and Management API credentials.

REQUIREMENTS:

1. **Create Auth0 Tenant** (or use existing):
   - Sign up at https://auth0.com
   - Create tenant (e.g., `accounter-dev.us.auth0.com`)
   - Note your domain for AUTH0_DOMAIN env var

2. **Create Auth0 Application** (Regular Web Application):
   - Navigate to Applications → Create Application
   - Name: "Accounter Web App"
   - Type: Regular Web Application
   - Configure application settings:
     - Allowed Callback URLs: `http://localhost:3001/callback`,
       `https://accounter-prod.pages.dev/callback`
     - Allowed Logout URLs: `http://localhost:3001`, `https://accounter-prod.pages.dev`
     - Allowed Web Origins: `http://localhost:3001`, `https://accounter-prod.pages.dev`
     - Token Endpoint Authentication Method: Post
   - Save changes

3. **Create Auth0 API** (for JWT audience):
   - Navigate to Applications → APIs → Create API
   - Name: "Accounter API"
   - Identifier: `https://api.accounter.com` (use as AUTH0_AUDIENCE)
   - Signing Algorithm: RS256 (asymmetric, Auth0 default)
   - Save

4. **Configure JWT Settings**:
   - In API settings → Token Settings:
     - Token Expiration: 900 seconds (15 minutes)
     - Allow Offline Access: Yes (enables refresh tokens)
   - In API settings → RBAC Settings:
     - Enable RBAC: Yes
     - Add Permissions in the Access Token: Yes (for future permission claims)

5. **Enable Username-Password-Authentication**:
   - Navigate to Authentication → Database → Create DB Connection
   - Name: Username-Password-Authentication
   - Enable for "Accounter Web App" application
   - Configure password policy:
     - Minimum length: 8 characters
     - Require uppercase, lowercase, number, special character

6. **Create Machine-to-Machine Application** (for Management API):
   - Navigate to Applications → Create Application
   - Name: "Accounter M2M"
   - Type: Machine to Machine Applications
   - Authorize for: Auth0 Management API
   - Grant scopes:
     - `create:users` (pre-register users during invitations)
     - `update:users` (unblock users after invitation acceptance)
     - `delete:users` (cleanup expired invitations)
     - `read:users` (verify user status)
   - Save
   - Note Client ID and Client Secret for AUTH0_CLIENT_ID and AUTH0_CLIENT_SECRET

7. **Test Configuration**:
   - Navigate to Applications → APIs → Accounter API → Test
   - Use "Test" tab to get a test access token
   - Decode token at jwt.io to verify:
     - `iss` claim: `https://your-tenant.us.auth0.com/`
     - `aud` claim: `https://api.accounter.com`
     - `sub` claim: Auth0 user ID (format: `auth0|...`)

8. **Document Configuration**:
   - Create `docs/user-authentication-plan/auth0-setup.md`:
     - Domain
     - Application Client ID (for frontend)
     - API Identifier (audience)
     - M2M Client ID and Secret (for server)
     - JWKS endpoint: `https://{domain}/.well-known/jwks.json`

EXPECTED OUTPUT:

- Auth0 tenant configured
- Regular Web Application created
- API configured with RS256 signing
- M2M application created with Management API scopes
- Configuration documented in `docs/user-authentication-plan/auth0-setup.md`
- Test JWT obtained and verified

INTEGRATION: Configuration will be used by:

- Frontend: Auth0 SDK with Client ID for Universal Login
- Backend: JWT verification using JWKS endpoint
- Backend: Auth0ManagementProvider using M2M credentials

VALIDATION:

- Auth0 tenant accessible
- Universal Login page works (test by navigating to application login URL)
- M2M credentials can access Management API (test with curl or Postman)
- Configuration documented

RISK: Low (Auth0 UI configuration)

``

---

### Prompt 4.3: Auth0 Management API Provider

``

CONTEXT: Auth0 tenant is configured (Prompt 4.2). Now we need a provider that interacts with Auth0's
Management API to create blocked user accounts during the invitation flow.

**Flow**: When an admin invites a user:

1. Create invitation record in local database
2. Call Auth0 Management API to create user with `blocked: true`
3. Store Auth0 user ID in invitation record
4. Send invitation email with magic link
5. When user accepts, unblock Auth0 account and map to local user_id

TASK: Create Auth0ManagementProvider for user pre-registration and management.

REQUIREMENTS:

1. Install Auth0 Management API SDK:

   ```bash
   cd packages/server
   yarn add auth0
   ```

2. Create provider: `packages/server/src/modules/auth/providers/auth0-management.provider.ts`

   ```typescript
   import { ManagementClient } from 'auth0'
   import { Injectable, Scope, Inject } from 'graphql-modules'
   import { ENVIRONMENT } from '@shared/tokens'
   import type { Environment } from '@shared/types'

   @Injectable({ scope: Scope.Singleton })
   export class Auth0ManagementProvider {
     private client: ManagementClient

     constructor(@Inject(ENVIRONMENT) private env: Environment) {
       this.client = new ManagementClient({
         domain: env.auth0.domain,
         clientId: env.auth0.clientId,
         clientSecret: env.auth0.clientSecret
       })
     }

     async createBlockedUser(email: string): Promise<string> {
       // Create user with blocked status (prevents login until invitation accepted)
       const user = await this.client.users.create({
         email,
         connection: 'Username-Password-Authentication',
         email_verified: false,
         blocked: true,
         password: this.generateTemporaryPassword() // User will reset via invitation
       })
       return user.data.user_id! // Returns Auth0 user ID (e.g., "auth0|507f...")
     }

     async unblockUser(auth0UserId: string): Promise<void> {
       await this.client.users.update({ id: auth0UserId }, { blocked: false })
     }

     async deleteUser(auth0UserId: string): Promise<void> {
       // Cleanup for expired invitations
       await this.client.users.delete({ id: auth0UserId })
     }

     async sendPasswordResetEmail(auth0UserId: string): Promise<void> {
       await this.client.users.update(
         { id: auth0UserId },
         { email_verified: true } // Must be verified to receive password reset
       )
       // Trigger password change email via Auth0
       await this.client.tickets.changePassword({
         user_id: auth0UserId,
         result_url: `${this.env.frontendUrl}/login`
       })
     }

     private generateTemporaryPassword(): string {
       // Temporary password (user will reset via invitation link)
       // Meets Auth0 password requirements (8+ chars, upper, lower, number, special)
       const crypto = require('crypto')
       return crypto.randomBytes(16).toString('hex') + 'A1!'
     }
   }
   ```

3. Register provider in `packages/server/src/modules/auth/index.ts`:

   ```typescript
   import { createModule } from 'graphql-modules'
   import { Auth0ManagementProvider } from './providers/auth0-management.provider'

   export const authModule = createModule({
     id: 'auth',
     providers: [Auth0ManagementProvider]
   })
   ```

4. Write unit tests:
   - Mock Auth0 Management API client
   - Test createBlockedUser creates user with blocked: true
   - Test unblockUser updates blocked status
   - Test deleteUser calls Management API correctly
   - Test temporary password meets requirements

5. Write integration tests (requires Auth0 test tenant):
   - Create blocked user via Management API
   - Verify user exists in Auth0 with blocked: true
   - Unblock user
   - Verify blocked: false
   - Delete user
   - Verify user deleted

EXPECTED OUTPUT:

- Provider: `packages/server/src/modules/auth/providers/auth0-management.provider.ts`
- Module: `packages/server/src/modules/auth/index.ts`
- Tests: `packages/server/src/modules/auth/providers/__tests__/auth0-management.test.ts`
- Package: `auth0` SDK installed
- All tests passing

INTEGRATION: This provider will be used by:

- InvitationProvider (Prompt 5.1) to create blocked Auth0 users when invitations are sent
- Invitation acceptance flow to unblock users after password setup
- Cleanup job to delete expired invitation accounts

VALIDATION:

- Provider creates blocked users successfully
- Users cannot log in until unblocked
- Management API calls authenticated correctly with M2M credentials

RISK: Low (standard Auth0 Management API usage)

``

---

### Prompt 4.4: Parallel Authentication Testing (Feature Flag)

``

CONTEXT: All Auth0 infrastructure is built (authPluginV2, AuthContextV2Provider, AUTH_CONTEXT_V2
token) but NOT yet active. Now we need to test the new Auth0 authentication IN PARALLEL with
existing auth to validate it works correctly before the production cutover.

**CRITICAL**: This step enables controlled testing WITHOUT affecting existing users. Both auth
systems run simultaneously during this phase.

TASK: Register Auth0 providers in DI with feature flag control, enabling parallel testing while
keeping existing auth as the default.

REQUIREMENTS:

1. Update `packages/server/src/modules-app.ts` to register Auth0 providers:

   ```typescript
   import { AuthContextV2Provider } from './modules/auth/providers/auth-context-v2.provider'
   import { AUTH_CONTEXT_V2 } from './shared/tokens'

   export const application = createApplication({
     modules: [/* existing modules */],
     providers: [
       DBProvider,
       TenantAwareDBClient,
       // Keep existing auth providers active (don't remove)

       // NEW: Register Auth0 providers (feature-flag controlled)
       AuthContextV2Provider,
       {
         provide: AUTH_CONTEXT_V2,
         useFactory: async (provider: AuthContextV2Provider) => {
           return await provider.getAuthContext()
         },
         deps: [AuthContextV2Provider]
       }
     ]
   })
   ```

2. Create parallel testing script: `packages/server/src/scripts/test-auth0-parallel.ts`

   ```typescript
   import { DBProvider } from '@modules/app-providers/db.provider'
   import { AuthContextV2Provider } from '@modules/auth/providers/auth-context-v2.provider'

   async function testAuth0Parallel() {
     console.log('🧪 Testing Auth0 authentication in parallel...')

     // Get test JWT from Auth0 test user
     const testJWT = process.env.AUTH0_TEST_JWT
     if (!testJWT) {
       throw new Error('AUTH0_TEST_JWT environment variable required')
     }

     // Test JWT verification
     const rawAuth = { authType: 'jwt' as const, token: testJWT }
     const dbProvider = new DBProvider(/* config */)
     const authProvider = new AuthContextV2Provider(rawAuth, dbProvider, env)

     const authContext = await authProvider.getAuthContext()

     console.log('✅ Auth0 JWT verified successfully')
     console.log('  User ID:', authContext?.user?.userId)
     console.log('  Email:', authContext?.user?.email)
     console.log('  Business:', authContext?.tenant?.businessId)
     console.log('  Role:', authContext?.user?.roleId)

     // Test database query with Auth0 context
     const client = new TenantAwareDBClient(dbProvider, authContext)
     const result = await client.query('SELECT COUNT(*) as count FROM accounter_schema.charges')
     console.log('✅ Database query with Auth0 context successful')
     console.log('  Charges count:', result.rows[0].count)

     await client.dispose()
     console.log('✅ All parallel tests passed!')
   }

   testAuth0Parallel().catch(console.error)
   ```

3. Add yarn script to `packages/server/package.json`:

   ```json
   {
     "scripts": {
       "test:auth0-parallel": "tsx src/scripts/test-auth0-parallel.ts"
     }
   }
   ```

4. Create test user in Auth0:
   - Navigate to Auth0 dashboard → Users → Create User
   - Email: `test-auth0@example.com`
   - Password: `TestAuth0Pass123!`
   - Connection: Username-Password-Authentication
   - Blocked: No (for testing)
   - Create a mapping for the test user:
     ```sql
     INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
     VALUES (
        gen_random_uuid(),
        'auth0|...', -- Replace with ID from Auth0 dashboard
        (SELECT id FROM accounter_schema.businesses LIMIT 1), -- Or use specific business ID
        'business_owner'
     );
     ```

5. Obtain test JWT:

   ```bash
   curl --request POST \
     --url https://YOUR_DOMAIN.auth0.com/oauth/token \
     --header 'content-type: application/json' \
     --data '{
       "client_id":"YOUR_CLIENT_ID",
       "client_secret":"YOUR_CLIENT_SECRET",
       "audience":"https://api.accounter.com",
       "grant_type":"client_credentials"
     }'
   ```

   - Save access_token to `AUTH0_TEST_JWT` env var

6. Run parallel tests:

   ```bash
   AUTH0_TEST_JWT="eyJ..." yarn run test:auth0-parallel
   ```

7. Validate both auth systems work:
   - Test existing auth still works (e.g., login with existing user)
   - Test Auth0 works (parallel test script)
   - Both should pass simultaneously

8. Add monitoring metrics:
   - Log which auth system used per request
   - Track success/failure rates for both
   - Alert if Auth0 error rate > 1%

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules-app.ts` (Auth0 providers registered)
- Script: `packages/server/src/scripts/test-auth0-parallel.ts`
- Auth0 test user created and mapped
- Parallel testing succeeds
- **Both auth systems functional simultaneously**
- Monitoring in place

INTEGRATION: After this step:

- Auth0 providers registered in DI (but not used by default)
- Can test Auth0 flow with specific test users
- Existing users continue using old auth
- Ready for safe cutover (Prompt 4.6)

VALIDATION:

- AUTH_CONTEXT_V2 resolves correctly for Auth0 JWT
- Database queries work with Auth0 context
- RLS variables set correctly
- No impact on existing auth users
- Test script passes consistently

RISK: Low (parallel testing, no production impact)

``

---

### Prompt 4.5: Create Migration Test Users

``

CONTEXT: Parallel testing infrastructure is in place (Prompt 4.4). Before cutover, we need to create
a set of test users representing different roles and scenarios to validate the migration in staging.

TASK: Create comprehensive test dataset for Auth0 migration validation.

REQUIREMENTS:

1. Create test data script: `packages/server/src/scripts/create-migration-test-users.ts`

   ```typescript
   import { DBProvider } from '@modules/app-providers/db.provider'
   import { Auth0ManagementProvider } from '@modules/auth/providers/auth0-management.provider'

   const testUsers = [
     { email: 'owner-test@example.com', roleId: 'business_owner' },
     { email: 'accountant-test@example.com', roleId: 'accountant' },
     { email: 'employee-test@example.com', roleId: 'employee' },
     { email: 'scraper-test@example.com', roleId: 'scraper' }
   ]

   async function createMigrationTestUsers() {
     const dbProvider = new DBProvider(/* config */)
     const auth0Provider = new Auth0ManagementProvider(env)
     const client = await dbProvider.pool.connect()

     try {
       for (const testUser of testUsers) {
         console.log(`Creating test user: ${testUser.email}`)

         // 1. Create Auth0 user (unblocked for testing)
         const auth0UserId = await auth0Provider.createBlockedUser(testUser.email)
         await auth0Provider.unblockUser(auth0UserId)

         // 2. Create local business_users record
         await client.query(
           `INSERT INTO accounter_schema.business_users 
            (user_id, auth0_user_id, business_id, role_id)
            VALUES (gen_random_uuid(), $1, $2, $3)`,
           [auth0UserId, TEST_BUSINESS_ID, testUser.roleId]
         )

         console.log(`✅ Created ${testUser.email} (${testUser.roleId})`)
       }

       console.log('✅ All migration test users created')
     } finally {
       client.release()
     }
   }
   ```

2. Create test validation queries:

   ```sql
   -- Verify test users created correctly
   SELECT
     bu.user_id,
     bu.auth0_user_id,
     bu.role_id,
     'Test user ready' as status
   FROM accounter_schema.business_users bu
   WHERE bu.auth0_user_id LIKE 'auth0|%'
     AND business_id = 'TEST_BUSINESS_ID';
   ```

3. Create test scenarios document: `docs/user-authentication-plan/migration-test-scenarios.md`

   ```markdown
   ## Auth0 Migration Test Scenarios

   ### Test User Matrix

   | Email                       | Role           | Auth0 Status | Test Scenarios               |
   | --------------------------- | -------------- | ------------ | ---------------------------- |
   | owner-test@example.com      | business_owner | Active       | Full access, user management |
   | accountant-test@example.com | accountant     | Active       | Financial data access        |
   | employee-test@example.com   | employee       | Active       | Limited access               |
   | scraper-test@example.com    | scraper        | Blocked      | API key auth only            |

   ### Critical Test Scenarios

   1. **Login Flow**:
      - [ ] User logs in via Auth0 Universal Login
      - [ ] JWT token issued and verified
      - [ ] Auth context populated correctly
      - [ ] Business/role data mapped correctly

   2. **Authorization**:
      - [ ] Business owner can access all features
      - [ ] Accountant restricted from user management
      - [ ] Employee cannot view salary data
      - [ ] API key authentication works independently

   3. **Multi-Tenant Isolation**:
      - [ ] User from business A cannot access business B data
      - [ ] RLS policies enforced correctly
      - [ ] Cross-business queries blocked

   4. **Edge Cases**:
      - [ ] Expired JWT rejected
      - [ ] Invalid JWT signature rejected
      - [ ] User not in local database returns null context
      - [ ] Concurrent requests isolated correctly

   ### Rollback Test

   - [ ] Toggle USE_AUTH0=false
   - [ ] Restart server
   - [ ] Verify old auth works
   - [ ] Confirm < 1 minute downtime
   ```

4. Run test user creation:

   ```bash
   yarn run create-migration-test-users
   ```

5. Validate test users:
   - Login with each test user via Auth0 Universal Login
   - Obtain JWT tokens
   - Test GraphQL queries with each role
   - Verify RLS enforcement

6. Document test credentials:
   - Store in secure location (1Password, HashiCorp Vault, etc.)
   - Never commit to git
   - Share with QA team for staging validation

EXPECTED OUTPUT:

- Script: `packages/server/src/scripts/create-migration-test-users.ts`
- Test users created in Auth0 and local database
- Documentation: `docs/user-authentication-plan/migration-test-scenarios.md`
- Test credentials documented securely
- All test scenarios validated

INTEGRATION: These test users will be used to:

- Validate Auth0 authentication in staging
- Test role-based authorization
- Verify RLS enforcement
- Practice rollback procedure
- Train support team

VALIDATION:

- All test users can log in via Auth0
- Role-based access control works correctly
- Multi-tenant isolation verified
- Rollback procedure tested and documented

RISK: Very Low (test users only, staging environment)

``

---

### Prompt 4.6: Frontend Auth0 Integration (CRITICAL - Deploy Before Backend Switch)

``

CONTEXT: Backend Auth0 infrastructure is ready (Prompts 2.2-2.5, 4.1-4.5), but switching the backend
to Auth0-only would create a critical gap: users would have no way to log in via Auth0 UI while the
backend requires Auth0 tokens.

**CRITICAL SEQUENCING**: Deploy frontend Auth0 UI FIRST (this prompt), then switch backend to
Auth0-only (next prompt). This ensures zero-downtime migration - users always have Auth0 login
capability before backend requires it.

TASK: Integrate Auth0 React SDK into the client application with dual-auth support (users can choose
legacy or Auth0 login during transition).

REQUIREMENTS:

**PREREQUISITES CHECKLIST** (Must ALL be complete):

- [ ] Auth0 tenant configured (Prompt 4.2)
- [ ] Auth0 application settings obtained (domain, clientId, audience)
- [ ] Callback URLs configured in Auth0 dashboard
- [ ] Backend Auth0 verification ready (AuthContextProvider exists but not yet activated)
- [ ] Migration test users created (Prompt 4.5)

**IMPLEMENTATION**:

1. **Install Auth0 React SDK**:

   ```bash
   cd packages/client
   yarn add @auth0/auth0-react
   ```

2. **Configure Auth0Provider** (`packages/client/src/main.tsx`):

   ```typescript
   import { Auth0Provider } from '@auth0/auth0-react'

   const domain = import.meta.env.VITE_AUTH0_DOMAIN
   const clientId = import.meta.env.VITE_AUTH0_CLIENT_ID
   const audience = import.meta.env.VITE_AUTH0_AUDIENCE
   const redirectUri =  `${window.location.origin}/auth/callback`

   ReactDOM.createRoot(document.getElementById('root')!).render(
     <React.StrictMode>
       <Auth0Provider
         domain={domain}
         clientId={clientId}
         authorizationParams={{
           redirect_uri: redirectUri,
           audience: audience,
           scope: 'openid profile email'
         }}
         cacheLocation="localstorage"
         useRefreshTokens={true}
       >
         <App />
       </Auth0Provider>
     </React.StrictMode>
   )
   ```

3. **Add environment variables** (`packages/client/.env.example`):

   ```bash
   VITE_AUTH0_DOMAIN=your-tenant.us.auth0.com
   VITE_AUTH0_CLIENT_ID=your_client_id
   VITE_AUTH0_AUDIENCE=https://api.accounter.com
   ```

**Note on File Organization**: This project follows these conventions:

- UI components: `packages/client/src/components/` (including `login-page.tsx`)
- Page/Screen components: `packages/client/src/components/screens/`
- Routes configuration: `packages/client/src/router/`
- Main landing/home page: `/charges` (defined in `ROUTES.HOME`)

4. **Update existing login page** (`packages/client/src/components/login-page.tsx`):

   Modify the existing LoginPage component to add Auth0 login option alongside legacy auth:

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { useContext, useEffect, useState, type ReactElement } from 'react'
   import { useForm } from 'react-hook-form'
   import { useNavigate } from 'react-router-dom'
   import { toast } from 'sonner'
   import { z } from 'zod'
   import { zodResolver } from '@hookform/resolvers/zod'
   import { AuthContext } from '../providers/auth-guard.js'
   import { ROUTES } from '../router/routes.js'
   import { Button } from './ui/button.js'
   import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from './ui/form.js'
   import { Input } from './ui/input.js'

   const formSchema = z.object({
     username: z.string().min(2).max(50),
     password: z.string().min(2).max(50),
   })

   export function LoginPage(): ReactElement {
     const { loginWithRedirect, isAuthenticated } = useAuth0()
     const { authProvider } = useContext(AuthContext)
     const [showLegacyLogin, setShowLegacyLogin] = useState(false)
     const navigate = useNavigate()

     // Existing logout effect
     useEffect(() => {
       authProvider.logout()
     }, [authProvider])

     // Redirect if already authenticated via Auth0
     useEffect(() => {
       if (isAuthenticated) {
         navigate(ROUTES.HOME) // /charges
       }
     }, [isAuthenticated, navigate])

     const form = useForm<z.infer<typeof formSchema>>({
       resolver: zodResolver(formSchema),
       defaultValues: {
         username: '',
         password: '',
       },
     })

     function onSubmit(values: z.infer<typeof formSchema>) {
       try {
         authProvider.login(values.username, values.password).then(_user => {
           navigate(ROUTES.HOME) // /charges
         })
         toast.success('Success', {
           description: 'You have successfully logged in.',
         })
       } catch (error) {
         console.error(error)
         toast.error('Error', {
           description: 'Invalid credentials. Please try again.',
         })
       }
     }

     return (
       <div className="w-full flex flex-col justify-center items-center h-screen lg:grid lg:min-h-[200px] lg:grid-cols-2 xl:min-h-screen">
         <div className="flex items-center justify-center">
           {!showLegacyLogin ? (
             // Auth0 login (default)
             <div className="space-y-8 w-[300px]">
               <div className="grid gap-2 text-center">
                 <h1 className="text-3xl font-bold">Accounter</h1>
                 <h1 className="text-3xl font-bold">Login</h1>
                 <p className="text-balance text-muted-foreground">
                   Sign in to your account
                 </p>
               </div>
               <Button
                 onClick={() =>
                   loginWithRedirect({
                     appState: { returnTo: ROUTES.HOME }, // /charges
                   })
                 }
                 className="w-full font-semibold"
               >
                 Login with Auth0
               </Button>
               <Button
                 onClick={() => setShowLegacyLogin(true)}
                 variant="outline"
                 className="w-full"
               >
                 Use Legacy Login
               </Button>
             </div>
           ) : (
             // Legacy login form (existing)
             <Form {...form}>
               <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8 w-[300px]">
                 <div className="grid gap-2 text-center">
                   <h1 className="text-3xl font-bold">Accounter</h1>
                   <h1 className="text-3xl font-bold">Login</h1>
                   <p className="text-balance text-muted-foreground">Enter your credentials to login.</p>
                 </div>
                 <FormField
                   control={form.control}
                   name="username"
                   render={({ field }) => (
                     <FormItem>
                       <FormLabel>Username</FormLabel>
                       <FormControl>
                         <Input placeholder="Username" {...field} />
                       </FormControl>
                       <FormMessage />
                     </FormItem>
                   )}
                 />
                 <FormField
                   control={form.control}
                   name="password"
                   render={({ field }) => (
                     <FormItem>
                       <FormLabel>Password</FormLabel>
                       <FormControl>
                         <Input placeholder="Password" type="password" {...field} />
                       </FormControl>
                       <FormMessage />
                     </FormItem>
                   )}
                 />
                 <Button
                   disabled={form.formState.isSubmitting || !form.formState.isValid}
                   className="w-full font-semibold"
                   type="submit"
                 >
                   Login
                 </Button>
                 <Button
                   onClick={() => setShowLegacyLogin(false)}
                   variant="outline"
                   className="w-full"
                   type="button"
                 >
                   Back to Auth0 Login
                 </Button>
               </form>
             </Form>
           )}
         </div>
         <div className="hidden bg-muted lg:block bg-black rounded-tl-3xl rounded-bl-3xl">
           <div className="flex flex-row justify-center items-center h-screen">
             <img
               src="../../icons/guild-logo.svg"
               alt="nature"
               className="w-[100px] h-[100px] object-cover"
             />
           </div>
         </div>
       </div>
     )
   }
   ```

5. **Create Auth0 callback handler** (`packages/client/src/components/screens/auth-callback.tsx`):

   **Note**: Following project conventions, screens are stored under `components/screens/` rather
   than `pages/`.

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { useEffect, type ReactElement } from 'react'
   import { useNavigate } from 'react-router-dom'
   import { ROUTES } from '../../router/routes.js'

   export function AuthCallbackPage(): ReactElement {
     const { handleRedirectCallback, isLoading, error, isAuthenticated } = useAuth0()
     const navigate = useNavigate()

     useEffect(() => {
       const handleCallback = async () => {
         try {
           const result = await handleRedirectCallback()
           // Use appState.returnTo if available, otherwise default to home
           const returnTo = result?.appState?.returnTo || ROUTES.HOME // /charges
           navigate(returnTo)
         } catch (err) {
           console.error('Auth callback error:', err)
           navigate('/login?error=auth_failed')
         }
       }

       if (!isLoading && !error && !isAuthenticated) {
         handleCallback()
       } else if (isAuthenticated) {
         // Already authenticated, redirect to home
         navigate(ROUTES.HOME)
       }
     }, [isLoading, error, isAuthenticated, handleRedirectCallback, navigate])

     if (error) {
       return (
         <div className="flex items-center justify-center h-screen">
           <div className="text-center">
             <h1 className="text-2xl font-bold mb-4">Authentication Error</h1>
             <p className="text-muted-foreground mb-4">{error.message}</p>
             <button
               onClick={() => navigate('/login')}
               className="px-4 py-2 bg-primary text-primary-foreground rounded"
             >
               Return to Login
             </button>
           </div>
         </div>
       )
     }

     return (
       <div className="flex items-center justify-center h-screen">
         <div className="text-center">
           <h1 className="text-2xl font-bold mb-4">Processing authentication...</h1>
           <p className="text-muted-foreground">Please wait while we sign you in.</p>
         </div>
       </div>
     )
   }
   ```

6. **Update Urql client for dual-auth** (`packages/client/src/urql-client.ts`):

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { authExchange } from '@urql/exchange-auth'
   import { createClient, fetchExchange } from 'urql'

   export function createUrqlClient() {
     const { getAccessTokenSilently, isAuthenticated } = useAuth0()

     return createClient({
       url: import.meta.env.VITE_GRAPHQL_ENDPOINT,
       exchanges: [
         authExchange(async utils => {
           let token = null

           // Try Auth0 token first
           if (isAuthenticated) {
             try {
               token = await getAccessTokenSilently()
             } catch (err) {
               console.error('Failed to get Auth0 token:', err)
             }
           }

           // Fallback to legacy token (if Auth0 fails)
           if (!token) {
             token = localStorage.getItem('legacyAuthToken')
           }

           return {
             addAuthToOperation(operation) {
               if (!token) return operation
               return utils.appendHeaders(operation, {
                 Authorization: `Bearer ${token}`
               })
             },
             didAuthError(error) {
               return error.response?.status === 401
             },
             async refreshAuth() {
               // Auth0 SDK handles refresh automatically
               token = await getAccessTokenSilently({ ignoreCache: true })
             }
           }
         }),
         fetchExchange
       ]
     })
   }
   ```

7. **Add /auth/callback route** (`packages/client/src/router/index.tsx` or router config file):\n\n
   `typescript\n   import { AuthCallbackPage } from '../components/screens/auth-callback.js'\n\n   // Add to your router configuration:\n   const router = createBrowserRouter([\n     { path: '/login', element: <LoginPage /> },\n     { path: '/auth/callback', element: <AuthCallbackPage /> },\n     // ... existing routes\n   ])\n   `\n\n8.
   **Deploy frontend to staging**:

   ```bash
   git checkout -b frontend-auth0-integration
   git add packages/client
   git commit -m "feat: add Auth0 React SDK with dual-auth support"
   git push origin frontend-auth0-integration
   
   # Deploy to staging
   yarn run deploy:client:staging
   ```

**VALIDATION** (Staging environment):

- [ ] Auth0 login button appears on login page
- [ ] Clicking "Login with Auth0" redirects to Auth0 Universal Login
- [ ] After Auth0 login, user redirected to /auth/callback
- [ ] Callback page processes authentication and redirects to /charges (home page)
- [ ] Auth0 access token sent in Authorization header to GraphQL API
- [ ] Legacy login still works (fallback during transition)
- [ ] Users can toggle between Auth0 and legacy login
- [ ] No console errors

**PRODUCTION DEPLOYMENT**:

- Deploy frontend to production BEFORE switching backend (Prompt 4.7)
- Monitor for 24 hours to ensure Auth0 UI is stable
- Users can optionally use Auth0 login (while backend still accepts legacy)
- Zero downtime - users always have a working login method

EXPECTED OUTPUT:

- Installed: `@auth0/auth0-react` in `packages/client/package.json`
- Updated: `packages/client/src/main.tsx` (Auth0Provider wrapper)
- Updated: `packages/client/src/components/login-page.tsx` (dual-auth UI with Auth0 + legacy)
- Created: `packages/client/src/components/screens/auth-callback.tsx` (callback handler)
- Updated: `packages/client/src/urql-client.ts` (dual-auth support)
- Updated: `packages/client/src/router/index.tsx` (or router config - callback route added)
- Environment: `packages/client/.env.example` updated
- Frontend deployed to staging and validated
- All tests passing

INTEGRATION: This enables:

- Users to log in via Auth0 before backend requires it
- Zero-downtime migration when backend switches (Prompt 4.7)
- Gradual migration - users can try Auth0 while legacy still works
- Immediate rollback capability if frontend issues occur

VALIDATION:

- Frontend builds successfully
- Auth0 login flow works end-to-end in staging
- Legacy login still functional (fallback)
- No user lockout - always have a login method
- Console shows Auth0 access tokens in network requests

RISK: Low (frontend only, backend unchanged, dual-auth provides fallback)

**CRITICAL**: Do NOT proceed to Prompt 4.7 (backend switch) until:

1. Frontend deployed to production✅
2. Auth0 login validated by QA team ✅
3. 24-hour monitoring period passed ✅
4. Team confirms frontend stable ✅

``

---

### Prompt 4.7: Activate Auth0 Authentication (Backend Switch)

``

CONTEXT: Frontend Auth0 UI deployed and validated (Prompt 4.6). Users can now log in via Auth0.
Backend preparation complete:

- Auth0 infrastructure built and tested (Prompts 2.2-2.5, 4.1-4.3)
- Parallel testing validated (Prompt 4.4)
- Migration test users created and validated (Prompt 4.5)
- **Frontend Auth0 login deployed** (Prompt 4.6)

Now we perform the controlled backend cutover to make Auth0 the only accepted authentication method.

**CRITICAL**: This step requires frontend Auth0 UI already deployed (Prompt 4.6). Without it, users
would be locked out.

TASK: Activate Auth0 authentication on backend by replacing auth plugin and AUTH_CONTEXT provider.

REQUIREMENTS:

**PREREQUISITES CHECKLIST** (Must ALL be complete):

- [ ] Auth0 tenant fully configured (Prompt 4.2)
- [ ] AuthPluginV2 and AuthContextV2Provider tested in isolation (Prompts 2.2, 2.4)
- [ ] Parallel testing passed (Prompt 4.4)
- [ ] Migration test users validated in staging (Prompt 4.5)
- [ ] **Frontend Auth0 UI deployed to production** (Prompt 4.6) ⚠️ CRITICAL
- [ ] Frontend validated - users can log in via Auth0 ⚠️ CRITICAL
- [ ] Staging environment tested end-to-end with Auth0
- [ ] Rollback procedure tested and documented
- [ ] Team trained on rollback process
- [ ] Monitoring dashboards ready (authentication success/failure rates)
- [ ] Support team on standby

**CUTOVER PROCESS**:

1. **Update server entry point** (`packages/server/src/index.ts`):

   ```typescript
   // BEFORE (existing auth):
   const yoga = createYoga({
     plugins: [
       authPlugin(), // OLD: Remove this line
       useGraphQLModules(application)
       // ... other plugins
     ]
   })

   // AFTER (Auth0):
   const yoga = createYoga({
     plugins: [
       authPluginV2(), // NEW: Auth0 plugin
       useGraphQLModules(application)
       // ... other plugins
     ]
   })
   ```

2. **Update GraphQL Modules providers** (`packages/server/src/modules-app.ts`):

   ```typescript
   export const application = createApplication({
     modules: [/* existing modules */],
     providers: [
       DBProvider,
       TenantAwareDBClient,

       // REMOVE old auth providers (comment out, don't delete yet):
       // OldAuthContextProvider,
       // { provide: AUTH_CONTEXT, ... },

       // ACTIVATE Auth0 providers:
       AuthContextV2Provider,
       {
         provide: AUTH_CONTEXT, // Switch AUTH_CONTEXT to use V2
         useFactory: async (provider: AuthContextV2Provider) => {
           return await provider.getAuthContext()
         },
         deps: [AuthContextV2Provider]
       }
     ]
   })
   ```

3. **Deploy to staging**:

   ```bash
   git checkout -b auth0-backend-switch
   git add packages/server/src/index.ts packages/server/src/modules-app.ts
   git commit -m "feat: switch backend to Auth0 authentication (Step 4.7)"
   git push origin auth0-backend-switch
   
   # Deploy to staging
   yarn run deploy:server:staging
   ```

4. **Staging validation** (30-minute soak test):
   - [ ] Frontend Auth0 login works end-to-end (frontend→backend)
   - [ ] Existing test users can log in via Auth0
   - [ ] Auth0 tokens accepted by backend
   - [ ] All GraphQL queries execute successfully with Auth0 tokens
   - [ ] RLS enforcement verified
   - [ ] No authentication errors in logs
   - [ ] Performance acceptable (< 10% latency increase)

5. **Production deployment**:

   ```bash
   # Announce maintenance window
   # Deploy to production
   yarn run deploy:production
   
   # Monitor for 24 hours
   ```

6. **Post-deployment monitoring** (first 24 hours):
   - [ ] Authentication success rate > 99%
   - [ ] No increase in 401/403 errors
   - [ ] JWT verification errors < 0.1%
   - [ ] Database query performance stable
   - [ ] No RLS policy violations

**ROLLBACK PLAN** (if issues detected):

1. **Immediate rollback** (< 2 minutes):

   ```bash
   # Set environment flag
   export USE_AUTH0=false
   
   # Revert index.ts and modules-app.ts changes
   git revert HEAD
   
   # Redeploy
   yarn run deploy:production
   
   # Verify old auth works
   curl -H "Authorization: Bearer OLD_JWT" https://api.example.com/graphql
   ```

2. **Alternative: Environment flag rollback**:
   - If USE_AUTH0 flag implemented, toggle to false
   - Restart server
   - Old auth system activates immediately

3. **Communication**:
   - Notify users of brief interruption
   - Estimated downtime: < 1 minute
   - Send status update every 5 minutes during rollback

**RISK MITIGATION**:

- Maintenance window during low traffic (e.g., 3-5am)
- Gradual rollout: staging → production
- Feature flag for quick disable if needed
- Monitoring alerts for authentication failures
- Support team briefed and available

EXPECTED OUTPUT:

- Updated: `packages/server/src/index.ts` (authPluginV2 active)
- Updated: `packages/server/src/modules-app.ts` (AUTH_CONTEXT uses V2)
- Git branch: `auth0-cutover`
- Deployment to staging successful
- Staging validation passed
- Production deployment successful
- Post-deployment monitoring for 24 hours
- **Auth0 is now the PRIMARY authentication system**

INTEGRATION: After this step:

- All new logins use Auth0
- Existing sessions continue working (JWTs valid until expiration)
- Invitation flow uses Auth0 Management API
- Old auth code disabled but not deleted (kept for 7 days)

VALIDATION:

- Users can log in via Auth0 Universal Login
- JWT verification works correctly
- Authorization checks pass
- RLS enforcement intact
- No degradation in performance or security
- Zero data leakage or cross-tenant access

RISK: **HIGH** - This is the production cutover

**SUCCESS CRITERIA**:

- Authentication success rate > 99% (first 24 hours)
- No security incidents
- User feedback positive or neutral
- Support tickets < 5 related to auth
- Rollback not needed

**NEXT PHASE**: After 24 hours of stability, proceed to Prompt 4.7 (provider migration) to inject
TenantAwareDBClient with RLS enforcement.

``

---

### Prompt 4.8: Pilot Provider Migration (Inject TenantAwareDBClient)

``

CONTEXT: Auth0 authentication is now active and stable (Prompt 4.7 completed). The
TenantAwareDBClient infrastructure was set up in Phase 2 (Prompt 2.6), and is registered as a
GraphQL Modules provider but NOT YET INJECTED into any providers. AuthContext is now properly
populated with Auth0 user data, making TenantAwareDBClient fully functional.

Now we can safely migrate providers from `DBProvider` (raw database access) to `TenantAwareDBClient`
(RLS-enforced access via DI injection).

**Architecture Note**: TenantAwareDBClient requires AuthContext to be populated (businessId, userId,
roleId). Pre-Auth0, AuthContext was null. Post-Auth0, AuthContext is populated from JWT
verification. This is why provider migration happens NOW (after Auth0 activation).

**CRITICAL**: This prompt also **removes temporary RLS context code** from Prompt 2.9 (the RLS
bridge used during Phase 3-4 transition). Now that providers use TenantAwareDBClient, the temporary
middleware/plugin code is no longer needed.

TASK: Migrate one pilot provider (BusinessesProvider) to inject TenantAwareDBClient instead of
DBProvider, **remove Prompt 2.9 temporary code**, add ESLint rules to prevent regressions, and
validate RLS enforcement.

REQUIREMENTS:

**1. Create ESLint Rule** (`eslint.config.mjs`):

```javascript
// Add to existing eslint.config.mjs (ESLint 9+ flat config)
export default [
  // ... existing configs

  // Prevent DBProvider/pool usage in resolvers and providers
  {
    files: ['**/resolvers/**/*.ts', '**/providers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/db.provider*', '**/app-providers/db.provider*'],
              message:
                'Providers must inject TenantAwareDBClient for RLS enforcement. Only migrations and scripts can access DBProvider directly.'
            }
          ]
        }
      ]
    }
  },

  // Exempt migrations, scripts, and tests
  {
    files: ['**/migrations/**/*.ts', '**/scripts/**/*.ts', '**/*.test.ts'],
    rules: {
      'no-restricted-imports': 'off' // These CAN use DBProvider
    }
  }
]
```

**2. Pilot Provider Migration** (`packages/server/src/modules/financial-entities/providers/`):

- Files to update (examples):
  - `businesses.provider.ts`
  - Any other providers in this module that access the database

- Changes:

  ```typescript
  // BEFORE (provider using DBProvider or pool):
  @Injectable({ scope: Scope.Operation })
  export class BusinessesProvider {
    constructor(private dbProvider: DBProvider) {}

    async getBusinesses(businessId: string) {
      // Manual WHERE clause for tenant filtering
      const { rows } = await this.dbProvider.query(
        'SELECT * FROM accounter_schema.businesses WHERE business_id = $1',
        [businessId]
      )
      return rows
    }
  }

  // AFTER (provider using TenantAwareDBClient):
  @Injectable({ scope: Scope.Operation })
  export class BusinessesProvider {
    constructor(private db: TenantAwareDBClient) {}

    async getBusinesses() {
      // RLS automatically filters by business_id
      // No need for WHERE business_id = ... (RLS handles it)
      const { rows } = await this.db.query(
        'SELECT * FROM accounter_schema.businesses' // RLS adds WHERE clause
      )
      return rows
    }
  }
  ```

- Remove explicit WHERE business_id clauses (RLS handles tenant filtering)
- Change constructor injection from `DBProvider` to `TenantAwareDBClient`
- Remove businessId parameters (auth context provides this automatically)
- Keep using `this.db.query()` (same interface as pool.query())

**3. Remove Temporary RLS Fallback Code** (from Prompt 2.6 - TenantAwareDBClient):

Now that Auth0 is active and AuthContext is reliably populated, remove the TEMPORARY fallback to
`context.currentUser` from TenantAwareDBClient:

a. **Remove CONTEXT injection**:

File: `packages/server/src/modules/app-providers/tenant-db-client.ts`

```typescript
// REMOVE this constructor parameter:
@Inject(CONTEXT) private context: AccounterContext,

// Constructor should only inject:
constructor(
  private dbProvider: DBProvider,
  @Inject(AUTH_CONTEXT) private authContext: AuthContext,
) {}
```

b. **Remove fallback checks in authentication guards**:

Remove `|| !this.context.currentUser?.userId` fallback from three locations:

- `query()` method auth check (lines ~68-73)
- `transaction()` method auth check (lines ~101-106)
- `setRLSVariables()` method auth check (lines ~209-214)

```typescript
// BEFORE (with fallback):
if (!this.authContext && !this.context.currentUser?.userId) {
  throw new GraphQLError('Auth context not available...')
}

// AFTER (Auth0 only):
if (!this.authContext) {
  throw new GraphQLError('Auth context not available...')
}
```

c. **Remove fallback in businessId calculation**:

File: `packages/server/src/modules/app-providers/tenant-db-client.ts`, `setRLSVariables()` method

```typescript
// BEFORE (with fallback):
const businessIdValue = tenant?.businessId ?? this.context.currentUser?.userId ?? null

// AFTER (Auth0 only):
const businessIdValue = tenant?.businessId
if (!businessIdValue) {
  throw new Error('Missing businessId in AuthContext')
}
```

d. **Clean up provider-specific fallbacks**:

File: `packages/server/src/modules/corporate-taxes/providers/corporate-taxes.provider.ts`

```typescript
// BEFORE (with fallback):
@Inject(CONTEXT) private context: GraphQLModules.GlobalContext,

private get businessId() {
  return this.authContext?.tenant?.businessId ?? this.context.currentUser?.userId;
}

// AFTER (Auth0 only):
// Remove @Inject(CONTEXT) injection entirely

private get businessId() {
  if (!this.authContext?.tenant?.businessId) {
    throw new Error('Missing businessId in AuthContext');
  }
  return this.authContext.tenant.businessId;
}
```

e. **Remove context.rlsClient type definition** (if it was added):

File: `packages/server/src/shared/types/index.ts`

```typescript
// REMOVE if present:
rlsClient?: PoolClient
```

From AccounterContext interface.

f. **Verification commands**:

```bash
# Should find NO matches after cleanup:
rg "Phase 2.6|Phase 3.2|TEMPORARY.*RLS|context\.currentUser\.userId" \
  packages/server/src/modules/app-providers/tenant-db-client.ts

# Should find NO matches:
rg "@Inject\(CONTEXT\).*private context.*AccounterContext" \
  packages/server/src/modules/app-providers/tenant-db-client.ts

# All providers should use TenantAwareDBClient (no fallback logic):
rg "constructor.*private db: TenantAwareDBClient" \
  packages/server/src/modules/**/providers/*.provider.ts
# Expected: Many matches (all migrated providers, including charges.provider.ts)
```

g. **Provider Migration Note**:

Providers that were migrated to `TenantAwareDBClient` during Phase 3 (like `charges.provider.ts`)
require **NO CHANGES** - they're already using the final pattern. Only TenantAwareDBClient's
internal implementation is being cleaned up.

**4. Add Integration Tests** (Verify RLS enforcement):

```typescript
// packages/server/src/modules/financial-entities/providers/__tests__/businesses.provider.test.ts

describe('BusinessesProvider (with RLS)', () => {
  it('should isolate tenant data via TenantAwareDBClient', async () => {
    // Setup: Create two businesses with data
    const business1 = await createTestBusiness({ name: 'Business A' })
    const business2 = await createTestBusiness({ name: 'Business B' })

    await createTestData(business1.id, {/* data for A */})
    await createTestData(business2.id, {/* data for B */})

    // Test: Instantiate provider with business A auth context
    const providerA = createTestProvider(BusinessesProvider, {
      authContext: {
        tenant: { businessId: business1.id },
        user: { userId: business1.ownerId }
      }
    })

    const resultA = await providerA.getBusinesses()

    // Verify: Only business A's data returned
    expect(resultA).toContainEqual(expect.objectContaining({ name: 'Business A' }))
    expect(resultA).not.toContainEqual(expect.objectContaining({ name: 'Business B' }))

    // Test: Instantiate provider with business B auth context
    const providerB = createTestProvider(BusinessesProvider, {
      authContext: {
        tenant: { businessId: business2.id },
        user: { userId: business2.ownerId }
      }
    })

    const resultB = await providerB.getBusinesses()

    // Verify: Only business B's data returned
    expect(resultB).toContainEqual(expect.objectContaining({ name: 'Business B' }))
    expect(resultB).not.toContainEqual(expect.objectContaining({ name: 'Business A' }))
  })

  it('should set RLS variables in transaction', async () => {
    // Monitor pg_stat_activity during test
    const provider = createTestProvider(BusinessesProvider, {
      authContext: {
        tenant: { businessId: 'test-business-id' },
        user: { userId: 'test-user-id' }
      }
    })

    await provider.getBusinesses()

    // Query database to verify SET LOCAL commands were executed
    const { rows } = await testDbProvider.query(`
      SELECT query FROM pg_stat_activity 
      WHERE application_name = 'accounter-server'
      AND query LIKE '%SET LOCAL%'
    `)

    // Verify SET LOCAL commands executed
    expect(rows.some(r => r.query.includes('SET LOCAL app.current_business_id'))).toBe(true)
    expect(rows.some(r => r.query.includes('SET LOCAL app.current_user_id'))).toBe(true)
  })

  it('should reuse transaction for multiple queries in provider', async () => {
    // Provider makes multiple queries in a single business logic operation
    const connectionsBefore = await getActiveConnections()

    const provider = createTestProvider(BusinessesProvider, {
      authContext: mockAuthContext
    })

    // Execute provider method that makes multiple queries
    await provider.getBusinessesWithDetails() // Multiple queries internally

    const connectionsAfter = await getActiveConnections()

    // Verify connection count increased by 1 (not per query)
    expect(connectionsAfter - connectionsBefore).toBe(1)
  })
})
```

**4. Deploy to Staging & Validate**:

```bash
# Run ESLint
yarn lint

# Run tests
yarn test packages/server/src/modules/financial-entities/providers

# Deploy to staging
git checkout -b migrate-businesses-provider
git add .
git commit -m "feat: migrate businesses provider to TenantAwareDBClient with RLS"
git push origin migrate-businesses-provider

yarn run deploy:staging

# Staging validation (2 hours)
- Create test businesses
- Verify tenant isolation via GraphQL queries
- Monitor RLS enforcement in database logs
- Check performance (< 10% overhead)
```

**5. Production Deployment** (After staging validation):

```bash
# Deploy to production
yarn run deploy:production

# Monitor for 48 hours:
- RLS policy violations (should be zero)
- Query performance
- Error rates
- Cross-tenant access attempts (should be blocked)
```

EXPECTED OUTPUT:

- Updated: `eslint.config.mjs` (no-restricted-imports rule)
- Updated: `packages/server/src/modules/financial-entities/providers/*.ts` (use TenantAwareDBClient)
- Added: Integration tests for RLS enforcement
- Git branch: `migrate-businesses-provider`
- ESLint catches direct DBProvider imports in providers
- All tests pass
- Staging validation successful
- Production deployment successful

INTEGRATION: After this step:

- Businesses providers use RLS-enforced queries via TenantAwareDBClient
- Tenant isolation verified
- ESLint prevents regressions
- Ready to migrate remaining providers incrementally

VALIDATION:

- ESLint rule active (test by trying to import DBProvider in provider)
- All businesses provider tests pass
- RLS variables set correctly (verified in integration tests)
- No cross-tenant data leaks
- Performance acceptable (< 10% overhead)
- Production stable after 48 hours

RISK: **MEDIUM** - First operational use of TenantAwareDBClient in production

**ROLLBACK PLAN**: Revert provider constructor injections to use `DBProvider` if issues occur

**NEXT STEPS**:

- Prompt 4.9: Switch from adminContextPlugin to AdminContextProvider (DI-based admin context)
- Migrate remaining providers incrementally (one module per week)
- Eventually deprecate direct DBProvider usage in providers (Phase 5)
- Update ESLint rules to enforce TenantAwareDBClient usage

``

---

### Prompt 4.9: AdminContext Switch (Plugin → Provider)

``

CONTEXT: Prompt 4.8 successfully migrated BusinessesProvider to use TenantAwareDBClient via DI
injection. Auth0 authentication is stable and `AUTH_CONTEXT` is reliably populated. The
AdminContextProvider was created in Prompt 2.7 but left inactive (adminContextPlugin still handles
admin context loading).

Now that AuthContext is stable, we can safely switch from plugin-based admin context to
provider-based admin context for proper DI integration.

**Architecture Improvement**: Converting adminContextPlugin to AdminContextProvider provides:

- ✅ Proper GraphQL Modules DI integration
- ✅ Request-scoped caching (no cross-tenant leakage risk)
- ✅ Can inject TenantAwareDBClient (RLS enforced on admin queries)
- ✅ Direct provider injection for async admin context loading
- ✅ Testable in isolation with mock dependencies

TASK: Register AdminContextProvider in DI, update resolvers/providers to inject AdminContextProvider
directly, remove adminContextPlugin.

REQUIREMENTS:

**1. Register AdminContextProvider** (`packages/server/src/modules-app.ts`):

```typescript
import { AdminContextProvider } from './modules/admin-context/providers/admin-context.provider.js'

export const application = createApplication({
  modules: [/* ... */],
  providers: [
    DBProvider,
    TenantAwareDBClient,
    AdminContextProvider // NEW
  ]
})
```

**2. Update resolvers/providers to inject AdminContextProvider** (examples):

```typescript
// packages/server/src/modules/charges/providers/charges.provider.ts
import { Injectable, Scope } from 'graphql-modules'
import { AdminContextProvider } from '@modules/admin-context/providers/admin-context.provider'
import { TenantAwareDBClient } from '@modules/app-providers/tenant-db-client'
import { GraphQLError } from 'graphql'

@Injectable({ scope: Scope.Operation })
export class ChargesProvider {
  constructor(
    private adminProvider: AdminContextProvider,
    private db: TenantAwareDBClient
  ) {}

  async getCharges() {
    const adminContext = await this.adminProvider.getAdminContext()
    if (!adminContext?.businessOwner) {
      throw new GraphQLError('Forbidden', {
        extensions: { code: 'FORBIDDEN' }
      })
    }

    // Use adminContext.businessOwner, adminContext.financialEntities
    return this.db.query('SELECT * FROM charges')
  }
}
```

**3. Remove adminContextPlugin** (`packages/server/src/index.ts`):

```typescript
// BEFORE:
const yoga = createYoga({
  plugins: [
    authPlugin(),
    adminContextPlugin(), // <-- REMOVE THIS
    useGraphQLModules(application)
    // ...
  ]
})

// AFTER:
const yoga = createYoga({
  plugins: [
    authPlugin(),
    // adminContextPlugin removed - using AdminContextProvider via DI
    useGraphQLModules(application)
    // ...
  ]
})
```

**4. Delete plugin file**:

```bash
rm packages/server/src/plugins/admin-context-plugin.ts
```

**5. Update all resolvers/providers using adminContext**:

- Find all usages: `rg "context\.adminContext" packages/server/src`
- Replace with constructor injection:

  ```typescript
  // BEFORE:
  async resolver(parent, args, context) {
    if (!context.adminContext?.businessOwner) { /* ... */ }
  }

  // AFTER:
  @Injectable()
  class SomeProvider {
    constructor(private adminProvider: AdminContextProvider) {}

    async method() {
      const adminContext = await this.adminProvider.getAdminContext()
      if (!adminContext?.businessOwner) { /* ... */ }
    }
  }
  ```

**6. Write integration tests**:

```typescript
// packages/server/src/modules/admin-context/__tests__/admin-context-integration.test.ts
describe('AdminContext DI Integration', () => {
  it('should load admin context via provider injection', async () => {
    // Execute query requiring admin context
    // Verify businessOwner and financialEntities loaded
  })

  it('should isolate admin context between concurrent requests', async () => {
    // Execute concurrent queries with different auth contexts
    // Verify each gets correct isolated admin context
  })

  it('should cache admin context within single request', async () => {
    // Execute multiple operations in same request
    // Verify admin context loaded once, cached for subsequent calls
  })

  it('should enforce RLS on admin context queries', async () => {
    // Verify TenantAwareDBClient used for loading business owner
    // Verify RLS session variables set correctly
  })
})
```

**7. Validation tasks**:

- All resolvers compile and start correctly
- Admin context loads for authenticated requests
- Unauthenticated requests get null admin context (no errors)
- RLS enforced on business owner and financial entities queries
- Cache works within request, isolated between requests
- No global cache leakage
- All existing integration tests pass

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules-app.ts` (AdminContextProvider registered)
- Updated: `packages/server/src/index.ts` (adminContextPlugin removed)
- Deleted: `packages/server/src/plugins/admin-context-plugin.ts`
- Updated: All providers/resolvers using admin context (inject AdminContextProvider)
- Tests: `packages/server/src/modules/admin-context/__tests__/admin-context-integration.test.ts`
- All tests passing
- Git branch: `feature/admin-context-provider`

INTEGRATION:

- AdminContextProvider uses TenantAwareDBClient (RLS enforced)
- AUTH_CONTEXT available from Phase 4.6 (Auth0 active)
- Operation-scoped caching (isolated per request)
- Type-safe injection across all modules

VALIDATION:

- Server starts successfully
- Admin context loads correctly
- No authentication errors
- RLS verification: Admin queries filtered by business_id
- Cache isolation verified (concurrent request tests)
- All business logic tests pass

DEPLOYMENT:

1. Deploy during low-traffic window
2. Monitor logs for "adminContext" errors
3. Watch for RLS violations (cross-tenant data access)
4. Verify admin features work (user management, business settings)
5. Check response times (cache effectiveness)

ROLLBACK PLAN:

If issues detected:

1. Re-add adminContextPlugin to index.ts
2. Revert resolver constructor changes
3. Redeploy previous version

SUCCESS CRITERIA:

- Zero authentication errors
- Admin features work correctly
- RLS enforced on all admin context queries
- No cross-tenant data leakage
- Response times stable or improved

RISK: **LOW** - AdminContextProvider was tested in Prompt 2.7, only activation changes

**NEXT STEPS**:

- Migrate remaining providers incrementally (one module per week)
- Eventually deprecate direct DBProvider usage in providers (Phase 5)
- Update ESLint rules to enforce TenantAwareDBClient usage

``

---

### Prompt 4.10: Global Context Type Cleanup

``

CONTEXT: Auth0 is now active (Prompt 4.7), plugins have been removed, and all providers use
dependency injection via AuthContextProvider and AdminContextProvider (Prompts 4.8-4.9). The legacy
context properties (currentUser, adminContext, etc.) are no longer needed and should be removed from
types.

**CRITICAL**: This prompt was originally in Phase 2 but was moved here because removing legacy
context properties before Auth0 activation would break the server. This is the FINAL cleanup step
after all Auth0 migration is complete.

TASK: Update GraphQL Modules global context interface and remove legacy context properties.

REQUIREMENTS:

1. Update `packages/server/src/modules-app.ts` global context declaration:

   ```typescript
   export interface GlobalContext {
     request: Request
     rawAuth: RawAuth // From authPluginV2 (HTTP-level)
     // Note: Do NOT add authContext or adminContext here
     // These are accessed via provider injection (AuthContextProvider, AdminContextProvider)
   }

   export async function createGraphQLApp(env: Environment, pool: pg.Pool) {
     return createApplication<GlobalContext>({
       modules: [
         // ... modules
       ],
       providers: [
         DBProvider,
         AuthContextProvider,
         TenantAwareDBClient,
         AdminContextProvider,
         {
           provide: ENVIRONMENT,
           useValue: env
         }
       ]
     })
   }
   ```

2. Update `packages/server/src/shared/types/index.ts`:

   ```typescript
   import type { Request } from '@whatwg-node/fetch'
   import type { RawAuth } from '@plugins/auth-plugin-v2'

   export interface GraphQLContext {
     request: Request
     rawAuth: RawAuth
   }

   // Auth/admin contexts are accessed via provider injection, not context object
   ```

3. **Verify no legacy context access patterns remain**:

   ```bash
   # Find all references to old context properties
   rg "context\.currentUser" packages/server/src
   rg "context\.adminContext" packages/server/src
   rg "context\.authContext" packages/server/src
   ```

   **Expected result**: No matches (all should have been migrated in previous prompts)

   If any found, replace with:

   ```typescript
   // OLD: Access from context (should not exist anymore)
   const user = context.currentUser
   const adminContext = context.adminContext

   // NEW: Inject in provider constructor
   @Injectable({ scope: Scope.Operation })
   export class MyProvider {
     constructor(
       private authProvider: AuthContextProvider,
       private adminProvider: AdminContextProvider
     ) {}

     async myMethod() {
       const authContext = await this.authProvider.getAuthContext()
       const adminContext = await this.adminProvider.getAdminContext()
       if (!authContext?.user) {
         throw new GraphQLError('Unauthorized')
       }
       const businessOwner = adminContext?.businessOwner
     }
   }
   ```

4. Update resolver type definitions (if needed):

   ```typescript
   import type { GraphQLContext } from '@shared/types'

   export const resolvers: Resolvers<GraphQLContext> = {
     Query: {
       // Resolvers should NOT access authContext from context
       // Instead, inject providers and call provider methods
     }
   }
   ```

5. Write tests:
   - GlobalContext types compile correctly
   - rawAuth accessible from context

- Auth context NOT in context (accessed via provider injection)
- Admin context NOT in context (accessed via provider injection)
- All resolvers compile with new types
- **All existing integration tests still pass**

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules-app.ts` (cleaned GlobalContext)
- Updated: `packages/server/src/shared/types/index.ts` (minimal GraphQLContext)
- **ZERO code changes in resolvers/providers** (should already be using provider injection)
- Tests: `packages/server/src/__tests__/context-types.test.ts`
- TypeScript compilation succeeds
- All tests passing

VALIDATION:

- TypeScript compilation succeeds
- **No references to legacy context properties** (verified with rg searches)
- All auth/admin access via provider injection
- Context types accurate and minimal
- **All integration tests pass** (proves migration complete)

RISK: **LOW** - Just type cleanup, all code already migrated in previous prompts

BENEFITS:

- ✅ Clear separation: HTTP context (rawAuth) vs business context (AUTH_CONTEXT)
- ✅ Type-safe provider injection across modules
- ✅ Consistent architecture (DI-first, not context-passing)
- ✅ Easier testing (mock providers vs mocking context)
- ✅ Prevents accidental context property access (TypeScript errors)

DEPLOYMENT:

- Deploy as part of Auth0 rollout (same maintenance window as Prompt 4.8)
- No separate deployment needed
- If deployed separately, verify TypeScript compilation succeeds first

ROLLBACK PLAN:

- Revert GlobalContext interface to include legacy properties
- No code changes needed (all providers already use injection)

``

---

## Phase 5: Post-Migration Cleanup (After 7 Days Stability)

### Prompt 5.1: Remove Deprecated Authentication Code

``

CONTEXT: Auth0 authentication has been running successfully in production for 7 days with no
incidents. The old authentication code is no longer needed and can be safely removed.

**CRITICAL**: Only proceed if:

- 7+ days since Auth0 backend cutover (Prompt 4.7)
- Zero authentication-related incidents
- No rollbacks performed
- Team confidence high
- Monitoring shows 100% Auth0 JWT usage (no old auth attempts)

TASK: Remove old authentication code, test infrastructure, and cleanup deprecated files.

REQUIREMENTS:

1. **Audit deprecated code**:

   ```bash
   # Find all old auth-related files
   find packages/server/src -name "*auth*" -not -name "*v2*" | grep -E "(plugin|provider)"
   ```

2. **Verify Prompt 2.9 temporary code was removed** (should have been cleaned in Prompt 4.8):

   ```bash
   # Search for any remaining temporary RLS context bridge code
   rg "Phase 2.9|RLS Context Bridge|TEMPORARY.*Prompt 2.9" packages/server/src
   
   # Expected result: No matches found
   # If matches found: These should have been removed in Prompt 4.8 - investigate and remove
   ```

3. **Remove old auth plugin**:

   ```bash
   # Delete old auth plugin file
   rm packages/server/src/plugins/auth-plugin.ts # If different from auth-plugin-v2.ts
   
   # Remove from git history note (keep for reference)
   git rm packages/server/src/plugins/auth-plugin.ts
   ```

4. **Remove old AUTH_CONTEXT provider** (if separate from V2):
   - Delete old AuthContextProvider file
   - Remove from modules-app.ts providers (already done in Prompt 4.7)

5. **Remove backup files from migration**:
   - Delete `packages/server/src/modules/admin-context/providers/admin-context.provider.backup.ts`
     (created in Prompt 2.7)

6. **Remove temporary test infrastructure**:

   ```bash
   # Delete test endpoint created in Prompt 4.4
   rm packages/server/src/modules/auth/resolvers/test-auth0.resolver.ts
   
   # Remove migration validation script from Prompt 4.5
   rm packages/server/src/scripts/validate-auth0-migration.ts
   
   # Remove test user creation script
   rm packages/server/src/scripts/create-migration-test-users.ts
   ```

7. **Cleanup migration test users in Auth0**:
   - Create cleanup script using Auth0 Management API:

   ```typescript
   // packages/server/src/scripts/cleanup-migration-test-users.ts
   import { Auth0ManagementProvider } from '../modules/auth/providers/auth0-management.provider'

   const testUserIds = [
     'auth0|owner-test-id',
     'auth0|accountant-test-id',
     'auth0|employee-test-id',
     'auth0|scraper-test-id'
   ]

   async function cleanup() {
     const auth0 = new Auth0ManagementProvider()
     for (const userId of testUserIds) {
       await auth0.deleteUser(userId)
       console.log(`Deleted test user: ${userId}`)
     }
   }

   cleanup()
   ```

   - Run cleanup script and then delete it:

   ```bash
   yarn run cleanup-test-users
   rm packages/server/src/scripts/cleanup-migration-test-users.ts
   ```

   - Remove test credentials from secure storage (1Password, Vault, etc.)

8. **Remove USE_AUTH0 feature flag** (if it existed):

   ```typescript
   // packages/server/src/environment.ts
   // REMOVE (if present):
   USE_AUTH0: z.boolean().default(false),
   ```

9. **Audit legacy_business_users table**:

   ```bash
   # Search for references in codebase
   grep -r "legacy_business_users" packages/server/src
   
   # If NO references found:
   # Create migration to drop table
   # packages/migrations/src/YYYY-MM-DD-drop-legacy-business-users.sql
   ```

   ```sql
   -- Only execute if table is confirmed unused
   ALTER TABLE accounter_schema.legacy_business_users DROP CONSTRAINT IF EXISTS ...;
   DROP TABLE IF EXISTS accounter_schema.legacy_business_users CASCADE;
   ```

   - If references still exist: Document dependencies and create follow-up task

10. **Update documentation**:

- Remove migration-specific docs
- Update README to reflect Auth0 as primary auth
- Archive migration plan to `docs/archive/user-authentication-plan/`

11. **Git cleanup**:

    ```bash
    git checkout -b cleanup-old-auth
    git add -A
    git commit -m "chore: remove deprecated auth code after successful Auth0 migration"
    git push origin cleanup-old-auth
    # Create PR, get team review, merge
    ```

12. **Database cleanup** (optional, low priority):
    - Archive audit logs from migration test users
    - Remove migration-specific test data if desired
    - Keep for historical record if storage not an issue

EXPECTED OUTPUT:

- Old auth plugin files removed
- Feature flag removed
- Test scripts removed
- Documentation updated
- Git history clean
- All tests still passing with Auth0

VALIDATION:

- Server starts successfully
- Authentication works (Auth0 only)
- No references to old auth code
- Tests pass
- Production stable

RISK: Low (old code already disabled for 7 days)

``

---

### Prompt 5.2: Rename V2 Files to Standard Names

``

CONTEXT: Old auth code removed (Prompt 5.1). Now we can rename v2 files to standard names since
there's no longer a naming conflict.

TASK: Rename auth-plugin-v2.ts, AuthContextV2Provider, and AUTH_CONTEXT_V2 to remove v2 suffix.

REQUIREMENTS:

1. **Rename auth plugin file**:

   ```bash
   git mv packages/server/src/plugins/auth-plugin-v2.ts \
     packages/server/src/plugins/auth-plugin.ts
   ```

2. **Rename AuthContextV2Provider**:

   ```typescript
   // packages/server/src/modules/auth/providers/auth-context-v2.provider.ts
   // Rename file:
   git mv auth-context-v2.provider.ts auth-context.provider.ts

   // Update class name:
   export class AuthContextProvider {  // Was: AuthContextV2Provider
     // ... implementation unchanged
   }
   ```

3. **Rename AUTH_CONTEXT_V2 token**:

   ```typescript
   // packages/server/src/shared/tokens.ts
   export const AUTH_CONTEXT = new InjectionToken<AuthContext | null>('AuthContext')
   // Remove: export const AUTH_CONTEXT_V2 = ...
   ```

4. **Update all imports**:

   ```bash
   # Find all references to V2 names
   grep -r "AuthContextV2Provider" packages/server/src
   grep -r "AUTH_CONTEXT_V2" packages/server/src
   grep -r "authPluginV2" packages/server/src
   
   # Update to standard names (manual or sed)
   ```

5. **Update index.ts**:

   ```typescript
   // packages/server/src/index.ts
   const yoga = createYoga({
     plugins: [
       authPlugin(), // Was: authPluginV2()
       useGraphQLModules(application)
     ]
   })
   ```

6. **Update modules-app.ts**:

   ```typescript
   // packages/server/src/modules-app.ts
   import { AuthContextProvider } from './modules/auth/providers/auth-context.provider'
   import { AUTH_CONTEXT } from './shared/tokens'

   providers: [
     AuthContextProvider, // Was: AuthContextV2Provider
     {
       provide: AUTH_CONTEXT, // Was: AUTH_CONTEXT_V2
       useFactory: async (provider: AuthContextProvider) => {
         return await provider.getAuthContext()
       },
       deps: [AuthContextProvider]
     }
   ]
   ```

7. **Run all tests**:

   ```bash
   yarn test
   ```

8. **TypeScript compilation**:

   ```bash
   yarn run type-check
   ```

9. **Commit changes**:
   ```bash
   git add -A
   git commit -m "refactor: rename v2 auth files to standard names"
   git push origin cleanup-old-auth
   ```

EXPECTED OUTPUT:

- All v2 files renamed to standard names
- All imports updated
- TypeScript compilation succeeds
- All tests pass
- Code cleaner and more maintainable

VALIDATION:

- No references to "v2" in auth code
- Server starts successfully
- Authentication works correctly
- Tests pass

RISK: Very Low (just renaming, no logic changes)

``

---

### Prompt 5.3: Final Migration Documentation

``

CONTEXT: Auth0 migration complete and code cleanup finished. Now we need comprehensive documentation
for the team.

TASK: Create final documentation summarizing the migration, architecture, and operational
procedures.

REQUIREMENTS:

1. **Create Architecture Documentation**: `docs/architecture/authentication.md`

   ```markdown
   # Authentication Architecture

   ## Overview

   Accounter uses **Auth0** as the external identity provider for all user authentication. Auth0
   handles credentials, JWT issuance, and session management. The local system handles business
   authorization, roles, and permissions.

   ## Authentication Flow

   1. User navigates to login page
   2. Frontend redirects to Auth0 Universal Login
   3. User enters credentials
   4. Auth0 verifies credentials and issues JWT
   5. Frontend receives JWT and stores securely
   6. Frontend includes JWT in Authorization header for GraphQL requests
   7. Server verifies JWT signature using Auth0 JWKS endpoint
   8. Server maps Auth0 user ID to local business/role data
   9. Server enforces RLS using business_id from auth context

   ## Components

   - **authPlugin**: Extracts JWT from Authorization header
   - **AuthContextProvider**: Verifies JWT and maps to local user data
   - **TenantAwareDBClient**: Enforces RLS using auth context
   - **Auth0ManagementProvider**: Creates/manages Auth0 users via Management API

   ## Security Boundaries

   - **Primary**: Row-Level Security (RLS) at database level
   - **Secondary**: Application-level authorization checks
   - **JWT Verification**: RS256 asymmetric signing, verified against Auth0 JWKS
   - **Multi-Tenant Isolation**: Enforced by RLS policies on all tenant tables

   ## Configuration

   See `packages/server/.env.example` for required Auth0 environment variables.
   ```

2. **Create Operational Runbook**: `docs/operations/auth0-runbook.md`

   ```markdown
   # Auth0 Operations Runbook

   ## Common Tasks

   ### Invite New User

   1. Admin creates invitation via GraphQL mutation
   2. System calls Auth0 Management API to create blocked user
   3. Invitation email sent with magic link
   4. User clicks link, sets password, account unblocked
   5. User can now log in via Auth0 Universal Login

   ### Reset User Password

   Users can self-serve password resets via Auth0 Universal Login:

   - Click "Forgot Password" on login page
   - Auth0 sends password reset email
   - User sets new password

   ### Revoke User Access

   1. Admin removes user from business via GraphQL mutation
   2. User record marked as inactive in local database
   3. RLS policies prevent data access
   4. Optional: Block user in Auth0 to prevent login

   ### Troubleshooting

   #### User Cannot Log In

   - Check Auth0 dashboard: User → View → Blocked status
   - Check local database: business_users table, auth0_user_id mapping
   - Check Auth0 logs: Dashboard → Monitoring → Logs
   - Verify email verified in Auth0

   #### JWT Verification Failing

   - Check server logs for specific error
   - Verify AUTH0_DOMAIN and AUTH0_AUDIENCE config
   - Test JWKS endpoint: `curl https://{domain}/.well-known/jwks.json`
   - Decode JWT at jwt.io and verify claims

   #### Performance Issues

   - Check Auth0 status: https://status.auth0.com
   - Monitor JWT verification latency (should be < 50ms)
   - Check JWKS caching (should cache for 10+ minutes)
   - Verify database connection pool not exhausted
   ```

3. **Update README.md**:

   ```markdown
   ## Authentication

   Accounter uses Auth0 for user authentication. See:

   - [Architecture Documentation](docs/architecture/authentication.md)
   - [Operations Runbook](docs/operations/auth0-runbook.md)
   - [Auth0 Setup Guide](docs/user-authentication-plan/auth0-setup.md)
   ```

4. **Archive migration documentation**:

   ```bash
   mkdir -p docs/archive/user-authentication-plan
   mv docs/user-authentication-plan/*.md docs/archive/user-authentication-plan/
   # Keep only: auth0-setup.md, migration-summary.md
   ```

5. **Create migration summary**: `docs/user-authentication-plan/migration-summary.md`

   ```markdown
   # Auth0 Migration Summary

   **Migration Date**: [Date of Phase 4.6 cutover] **Duration**: [Total time from start to cleanup]
   **Downtime**: [Actual downtime during cutover]

   ## Phases Completed

   - [x] Phase 1: Database schema (business_users, roles, etc.)
   - [x] Phase 2: Core providers (DBProvider, TenantAwareDBClient, AuthContext)
   - [x] Phase 3: Row-Level Security (RLS policies on all tables)
   - [x] Phase 4: Auth0 integration and cutover
   - [x] Phase 5: Post-migration cleanup

   ## Metrics

   - Users migrated: [count]
   - Authentication success rate: [percentage]
   - Incidents during migration: [count]
   - Rollbacks performed: [count]

   ## Lessons Learned

   - [Key learnings from migration]
   - [Challenges encountered]
   - [Best practices discovered]
   ```

EXPECTED OUTPUT:

- Architecture documentation created
- Operations runbook created
- README updated
- Migration plan archived
- Migration summary documented
- Team trained on new authentication system

VALIDATION:

- Documentation accurate and comprehensive
- Team can operate Auth0 independently
- Runbook tested with real scenarios

RISK: None (documentation only)

**MIGRATION COMPLETE! 🎉**

``

---

## Phase 6: Role-Based Authorization

**Note**: Only proceed after Phases 1-5 are stable in production for at least 7 days. Authorization
checks are additive — the system remains fully operative throughout this phase.

### Prompt 6.1: GraphQL Authorization Directives

``

CONTEXT: Auth0 authentication is active (Phase 4), all providers use TenantAwareDBClient (Phase
4.8), and the codebase is clean after Phase 5 cleanup. The next layer of security is role-based
authorization exposed as GraphQL schema directives. Currently any authenticated user can call any
mutation — this prompt closes that gap.

**Note**: Initial implementation uses role-based checks only (`if roleId === 'business_owner'`). The
`permissions` and `role_permissions` tables exist in the database (created in Phase 1) but remain
unpopulated and unused for now. Granular permission-based authorization is a future enhancement.

TASK: Implement `@requiresAuth` and `@requiresRole` GraphQL directives and the schema-level
transformer that enforces them.

REQUIREMENTS:

1. Create directive definitions (`packages/server/src/modules/auth/auth.graphql`):

   ```graphql
   directive @requiresAuth on FIELD_DEFINITION
   directive @requiresRole(role: String!) on FIELD_DEFINITION
   directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION
   ```

2. Create directive transformer: `packages/server/src/modules/auth/directives/auth-directives.ts`

   ```typescript
   import { mapSchema, getDirective, MapperKind } from '@graphql-tools/utils'
   import { defaultFieldResolver, GraphQLSchema } from 'graphql'
   import { GraphQLError } from 'graphql'
   import type { AuthContextProvider } from '../providers/auth-context.provider'

   export function authDirectiveTransformer(schema: GraphQLSchema): GraphQLSchema {
     return mapSchema(schema, {
       [MapperKind.OBJECT_FIELD]: fieldConfig => {
         const requiresAuthDirective = getDirective(schema, fieldConfig, 'requiresAuth')?.[0]
         const requiresRoleDirective = getDirective(schema, fieldConfig, 'requiresRole')?.[0]
         const requiresAnyRoleDirective = getDirective(schema, fieldConfig, 'requiresAnyRole')?.[0]

         if (!requiresAuthDirective && !requiresRoleDirective && !requiresAnyRoleDirective) {
           return fieldConfig
         }

         const { resolve = defaultFieldResolver } = fieldConfig

         return {
           ...fieldConfig,
           resolve: async (source, args, context, info) => {
             // Inject AuthContextProvider from GraphQL Modules DI
             const authProvider: AuthContextProvider = context.injector.get(AuthContextProvider)
             const authContext = await authProvider.getAuthContext()

             if (!authContext?.user) {
               throw new GraphQLError('Authentication required', {
                 extensions: { code: 'UNAUTHENTICATED' }
               })
             }

             if (requiresRoleDirective) {
               const role = requiresRoleDirective['role'] as string
               if (authContext.user.roleId !== role) {
                 throw new GraphQLError(`Requires role: ${role}`, {
                   extensions: { code: 'FORBIDDEN' }
                 })
               }
             }

             if (requiresAnyRoleDirective) {
               const roles = requiresAnyRoleDirective['roles'] as string[]
               if (!roles.includes(authContext.user.roleId)) {
                 throw new GraphQLError(`Requires one of roles: ${roles.join(', ')}`, {
                   extensions: { code: 'FORBIDDEN' }
                 })
               }
             }

             return resolve(source, args, context, info)
           }
         }
       }
     })
   }
   ```

3. Apply transformer in `packages/server/src/modules-app.ts`:

   ```typescript
   import { authDirectiveTransformer } from './modules/auth/directives/auth-directives.js'

   export const application = createApplication({/* ... */})

   // Apply directive transformer after createApplication
   export const transformedSchema = authDirectiveTransformer(application.schema)
   ```

4. Update `packages/server/src/index.ts` to use the transformed schema alongside the
   `useGraphQLModules` plugin. Use `useSchema` from `@envelop/core` to override the schema **after**
   `useGraphQLModules` (which still provides the executor and DI context):

   ```typescript
   import { useSchema } from '@envelop/core'
   import { application, transformedSchema } from './modules-app.js'

   const yoga = createYoga({
     plugins: [
       dbCleanupPlugin(),
       authPlugin(),
       useGraphQLModules(application), // Executor + DI context per operation
       useSchema(transformedSchema), // Override schema with directive-wrapped version
       useDeferStream()
       // ... other plugins
     ]
     // ... context factory
   })
   ```

   **Why this order matters**: `useGraphQLModules` registers the executor
   (`application.createExecution()`) and the per-operation DI container setup. `useSchema` runs
   after it in the same `onEnveloped` phase and overwrites the schema pointer to the
   directive-transformed version. Execution then runs against the transformed schema (with wrapped
   field resolvers), so directives are enforced — while DI injection via `context.injector`
   continues to work correctly.

5. Add `@requiresAuth` to all existing queries/mutations that require authentication:
   - Check current schema for unprotected fields
   - Add directives in the appropriate `.graphql` schema files

6. Write unit tests:
   - `@requiresAuth` passes when auth context exists
   - `@requiresAuth` throws UNAUTHENTICATED when no user
   - `@requiresRole` passes when role matches
   - `@requiresRole` throws FORBIDDEN when role doesn't match
   - `@requiresAnyRole` passes when any role matches
   - Directives stack (field with both `@requiresAuth` and `@requiresRole`)

7. Write integration tests:
   - Execute protected query as authenticated user → succeeds
   - Execute protected query as unauthenticated → 401 error
   - Execute role-restricted mutation as wrong role → 403 error
   - Execute role-restricted mutation as correct role → succeeds

EXPECTED OUTPUT:

- New: `packages/server/src/modules/auth/auth.graphql` (directive definitions)
- New: `packages/server/src/modules/auth/directives/auth-directives.ts`
- Updated: `packages/server/src/modules-app.ts` (apply transformer, export `transformedSchema`)
- Updated: `packages/server/src/index.ts` (`useSchema(transformedSchema)` added after
  `useGraphQLModules`)
- Updated: Existing `.graphql` files with `@requiresAuth` on protected fields
- Tests: `packages/server/src/modules/auth/directives/__tests__/auth-directives.test.ts`
- All tests passing

INTEGRATION: Directives provide declarative, schema-level authorization. Field-level business logic
(e.g., "accountant can view but not issue invoices") is handled by domain providers (Prompt
6.2-6.3).

VALIDATION:

- Schema transformer applies correctly
- All critical mutations protected
- Unauthenticated requests fail at directive level (not in provider)
- TypeScript compilation succeeds

RISK: Low (additive security; all existing functionality continues to work)

``

---

### Prompt 6.2: Authorization Provider Pattern

``

CONTEXT: Directives handle coarse-grained protection (auth required, role required). Complex,
domain-specific authorization logic — like "accountant can update but not delete, and only for their
own business" — belongs in a reusable provider class.

TASK: Create a base `AuthorizationProvider` class that domain providers can extend for consistent,
testable authorization logic.

REQUIREMENTS:

1. Create base provider: `packages/server/src/modules/auth/providers/authorization.provider.ts`

   ```typescript
   import { Injectable, Scope } from 'graphql-modules'
   import { GraphQLError } from 'graphql'
   import type { AuthContextProvider } from '../providers/auth-context.provider'
   import type { AuthUser } from '@shared/types/auth'

   @Injectable({ scope: Scope.Operation })
   export class AuthorizationProvider {
     constructor(protected authProvider: AuthContextProvider) {}

     async requireAuth(): Promise<AuthUser> {
       const auth = await this.authProvider.getAuthContext()
       if (!auth?.user) {
         throw new GraphQLError('Authentication required', {
           extensions: { code: 'UNAUTHENTICATED' }
         })
       }
       return auth.user
     }

     async requireRole(allowedRoles: string[]): Promise<AuthUser> {
       const user = await this.requireAuth()
       if (!allowedRoles.includes(user.roleId)) {
         throw new GraphQLError(`Access denied. Required roles: ${allowedRoles.join(', ')}`, {
           extensions: { code: 'FORBIDDEN' }
         })
       }
       return user
     }

     async requireBusinessOwner(): Promise<AuthUser> {
       return this.requireRole(['business_owner'])
     }

     async canWrite(): Promise<AuthUser> {
       // employee is read-only; business_owner and accountant can write general data
       // Note: scraper is NOT included here - it must be added explicitly in
       // domain providers that support scraper writes (e.g., transaction insertion)
       return this.requireRole(['business_owner', 'accountant'])
     }

     async canManageUsers(): Promise<AuthUser> {
       return this.requireRole(['business_owner'])
     }
   }
   ```

2. Register in `packages/server/src/modules/auth/index.ts`:

   ```typescript
   import { readFileSync } from 'node:fs'
   import { createModule } from 'graphql-modules'
   import { Auth0ManagementProvider } from './providers/auth0-management.provider.js'
   import { AuthorizationProvider } from './providers/authorization.provider.js'

   const __dirname = new URL('.', import.meta.url).pathname

   export const authModule = createModule({
     id: 'auth',
     dirname: __dirname,
     typeDefs: [readFileSync(`${__dirname}/auth.graphql`, 'utf-8')],
     providers: [Auth0ManagementProvider, AuthorizationProvider]
   })
   ```

   > `typeDefs` registers the directive SDL (`auth.graphql`) with GraphQL Modules so the directives
   > are present in the merged schema that `authDirectiveTransformer` then processes.

3. Write unit tests:
   - `requireAuth` returns user when authenticated
   - `requireAuth` throws UNAUTHENTICATED when no user
   - `requireRole` returns user when role matches
   - `requireRole` throws FORBIDDEN when role doesn't match
   - `requireBusinessOwner` restricts to business_owner
   - `canWrite` allows business_owner and accountant; blocks employee and scraper

EXPECTED OUTPUT:

- New: `packages/server/src/modules/auth/providers/authorization.provider.ts`
- Updated: `packages/server/src/modules/auth/index.ts`
- Tests: `packages/server/src/modules/auth/providers/__tests__/authorization.provider.test.ts`
- All tests passing

INTEGRATION: Domain providers (charges, invoices, etc.) extend or inject `AuthorizationProvider` to
avoid duplicating authorization logic. See Prompt 6.3 for a complete domain example.

RISK: Low (new provider, does not touch existing code)

``

---

### Prompt 6.3: Domain Authorization Provider Example (Charges)

``

CONTEXT: The base `AuthorizationProvider` is ready. Now demonstrate the pattern with a complete
domain example: `ChargesAuthorizationProvider`. This serves as the canonical pattern for all other
modules to follow.

TASK: Implement `ChargesAuthorizationProvider` and integrate it into the charges resolvers.

REQUIREMENTS:

1. Create: `packages/server/src/modules/charges/providers/charges-authorization.provider.ts`

   ```typescript
   import { Injectable, Scope } from 'graphql-modules'
   import { GraphQLError } from 'graphql'
   import { AuthorizationProvider } from '@modules/auth/providers/authorization.provider'
   import { TenantAwareDBClient } from '@modules/app-providers/tenant-db-client'

   @Injectable({ scope: Scope.Operation })
   export class ChargesAuthorizationProvider extends AuthorizationProvider {
     constructor(
       authProvider: AuthContextProvider,
       private db: TenantAwareDBClient
     ) {
       super(authProvider)
     }

     /** Any authenticated user may read charges (RLS enforces tenant isolation) */
     async canReadCharges(): Promise<void> {
       await this.requireAuth()
     }

     /** Only business_owner or accountant may create/update charges */
     async canWriteCharge(): Promise<void> {
       await this.requireRole(['business_owner', 'accountant'])
     }

     /** Only business_owner may delete charges */
     async canDeleteCharge(chargeId: string): Promise<void> {
       await this.requireBusinessOwner()

       // RLS already ensures the charge belongs to this tenant,
       // so a simple existence check is sufficient.
       const { rows } = await this.db.query(
         'SELECT id FROM accounter_schema.charges WHERE id = $1',
         [chargeId]
       )
       if (!rows.length) {
         throw new GraphQLError('Charge not found or access denied', {
           extensions: { code: 'NOT_FOUND' }
         })
       }
     }
   }
   ```

2. Register `ChargesAuthorizationProvider` in the charges module providers.

3. Inject into existing `ChargesProvider`:

   ```typescript
   @Injectable({ scope: Scope.Operation })
   export class ChargesProvider {
     constructor(
       private db: TenantAwareDBClient,
       private auth: ChargesAuthorizationProvider
     ) {}

     async updateCharge(id: string, input: UpdateChargeInput) {
       await this.auth.canWriteCharge()
       return updateCharge.run({ id, ...input }, this.db)
     }

     async deleteCharge(id: string) {
       await this.auth.canDeleteCharge(id)
       return deleteCharge.run({ id }, this.db)
     }
   }
   ```

4. Write tests:
   - `canReadCharges`: passes for all roles
   - `canWriteCharge`: passes for business_owner and accountant; blocks employee and scraper
   - `canDeleteCharge`: passes for business_owner only; returns NOT_FOUND for unknown charge
   - Integration: employee calling deleteCharge mutation gets FORBIDDEN

EXPECTED OUTPUT:

- New: `packages/server/src/modules/charges/providers/charges-authorization.provider.ts`
- Updated: `packages/server/src/modules/charges/providers/charges.provider.ts`
- Tests: `packages/server/src/modules/charges/providers/__tests__/charges-authorization.test.ts`
- All tests passing

INTEGRATION: This pattern is the template for all other modules. Document the pattern in
`docs/architecture/authorization-pattern.md` as a reference.

RISK: Low (new provider, changes confined to charges module)

``

---

### Prompt 6.4: Wire Authorization into All Resolvers

``

CONTEXT: The authorization pattern is established (Prompts 6.1-6.3). Now audit all existing
mutations/queries and add the appropriate authorization checks.

TASK: Systematically protect all GraphQL mutations and sensitive queries with role-based
authorization.

REQUIREMENTS:

1. Audit all mutations in the codebase:

   ```bash
   rg "type Mutation" --include="*.graphql" -l | xargs grep -h "^\s\+\w\+(" | sort
   ```

2. Build an authorization matrix and annotate the schema files:

   | Type     | Operation                   | Allowed Roles                       |
   | -------- | --------------------------- | ----------------------------------- |
   | Mutation | createInvitation            | business_owner                      |
   | Mutation | acceptInvitation            | any authenticated                   |
   | Mutation | generateApiKey              | business_owner                      |
   | Mutation | revokeApiKey                | business_owner                      |
   | Mutation | updateBusinessSettings      | business_owner                      |
   | Mutation | createCharge / updateCharge | business_owner, accountant          |
   | Mutation | deleteCharge                | business_owner                      |
   | Mutation | insertTransaction           | business_owner, accountant, scraper |
   | Mutation | createDocument              | business_owner, accountant          |
   | Mutation | issueInvoice                | business_owner                      |
   | Query    | viewSalaries                | business_owner                      |
   | Mutation | createSalary / updateSalary | business_owner                      |
   | Query    | viewAuditLogs               | business_owner                      |

3. Apply directives at the schema level for simple role checks:

   ```graphql
   type Mutation {
     updateBusinessSettings(input: BusinessSettingsInput!): Business!
       @requiresRole(role: "business_owner")
     insertTransaction(input: TransactionInput!): Transaction!
       @requiresAnyRole(roles: ["business_owner", "accountant", "scraper"])
   }
   ```

4. For mutations requiring context-aware checks (ownership confirmation), delegate to domain
   authorization providers instead of directives.

5. Add `@requiresAuth` to all queries returning tenant-specific data.

6. Write integration tests per module:
   - Test each role against each critical mutation
   - Verify exact error codes (UNAUTHENTICATED vs. FORBIDDEN)
   - Verify correct access is granted (not just that denial works)

7. Document the authorization matrix in `docs/architecture/authorization-matrix.md`.

EXPECTED OUTPUT:

- Updated: All `.graphql` schema files (directives applied)
- Updated: Domain providers using `AuthorizationProvider`
- New: `docs/architecture/authorization-matrix.md`
- Tests: Per-module integration tests covering all role combinations
- All tests passing

VALIDATION:

- Every mutation has at least `@requiresAuth`
- Role-based mutations produce FORBIDDEN (not 500) for wrong roles
- Employee cannot mutate data
- Scraper is limited to transaction insertion
- business_owner has full access

RISK: Medium (touches many resolvers; incremental module-by-module rollout recommended)

**APPROACH**: Roll out one module per day. Start with least-used modules; leave critical paths for
last. Run integration tests after each module.

``

---

## Phase 6 Complete - Role-Based Authorization Functional

**Achievement**: All mutations/queries protected by role-based authorization

**Critical Validation**:

- ✅ Directives enforce authentication and role checks at schema level
- ✅ Domain authorization providers encapsulate complex business logic
- ✅ Employee role is truly read-only (cannot mutate anything)
- ✅ Scraper role restricted to transaction insertion
- ✅ business_owner has full access including user management
- ✅ All integration tests pass with role matrix verified
- ✅ No unauthorized data access possible (defense in depth: RLS + directive + provider)

---

## Phase 7: Invitation Flow (Auth0 Pre-Registration)

### Prompt 7.1: Create Invitation Mutation

``

CONTEXT: Auth0 authentication is active, role-based authorization is enforced (Phase 6). Business
owners need a way to invite new users. The `invitations` and `business_users` tables were created in
Phase 1 but remain unused. This prompt implements the full invitation creation flow including Auth0
pre-registration.

**Flow**: Admin invites user → server creates local record + calls Auth0 Management API to create
blocked user → Auth0 sends password setup email → user sets password → user logs in → invitation
acceptance flow (Prompt 7.2).

TASK: Implement the `createInvitation` GraphQL mutation.

REQUIREMENTS:

1. Add to schema (`packages/server/src/modules/auth/auth.graphql`):

   ```graphql
   type Mutation {
     createInvitation(email: String!, roleId: String!): InvitationPayload!
       @requiresRole(role: "business_owner")
   }

   type InvitationPayload {
     id: ID!
     email: String!
     roleId: String!
     expiresAt: DateTime!
   }
   ```

2. Create resolver: `packages/server/src/modules/auth/resolvers/create-invitation.resolver.ts`

   Implement the following steps inside a single database transaction:

   a. Validate `roleId` is one of the allowed values (`business_owner`, `accountant`, `employee`,
   `scraper`) b. Check no active (non-expired, non-accepted) invitation exists for the same
   `email + business` combination c. Generate a cryptographically secure 64-character invitation
   token:

   ```typescript
   import { randomBytes } from 'crypto'
   const token = randomBytes(32).toString('hex') // 64 hex chars
   ```

   d. Generate a local `user_id` UUID for the future `business_users` row e. Call
   `auth0ManagementProvider.createBlockedUser(email)`:
   - Catches Auth0 errors; on rate-limit (429) returns user-friendly error
   - On any Auth0 error: abort transaction (no invitation record created) f. INSERT into
     `accounter_schema.invitations`:
   - `auth0_user_created: true`, `auth0_user_id: <from Auth0 response>`
   - `expires_at: NOW() + interval '7 days'`
   - `invited_by_user_id: authContext.user.userId` g. INSERT into `accounter_schema.business_users`:
   - `user_id: <generated UUID>`, `auth0_user_id: NULL` (linked on first login)
   - `business_id`, `role_id` from mutation arguments h. INSERT into `accounter_schema.audit_logs`:
   - `action: 'INVITATION_CREATED'`, `entity: 'Invitation'`, `entity_id: invitation.id`
   - `details: { email, roleId, auth0UserId }` i. Return invitation payload

3. Error handling:
   - Auth0 rate limit → `GraphQLError` with code `RATE_LIMITED` and `retryAfter` extension
   - Auth0 user already exists → `GraphQLError` with code `USER_ALREADY_EXISTS`
   - Duplicate active invitation → `GraphQLError` with code `INVITATION_ALREADY_PENDING`

4. Write tests:
   - business_owner can create invitation (happy path)
   - Auth0 Management API called with correct parameters (mock)
   - Invitation record inserted with correct fields
   - `business_users` row pre-created (auth0_user_id NULL)
   - Audit log entry created
   - Duplicate active invitation rejected
   - Auth0 rate limit handled gracefully (mocked 429)
   - employee calling mutation gets FORBIDDEN

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules/auth/auth.graphql`
- New: `packages/server/src/modules/auth/resolvers/create-invitation.resolver.ts`
- Tests: `packages/server/src/modules/auth/__tests__/create-invitation.test.ts`
- All tests passing

INTEGRATION: Depends on `Auth0ManagementProvider` (Prompt 4.3). The `business_users` row pre-created
here is completed in Prompt 7.2 when the user accepts and `auth0_user_id` is set.

RISK: Medium (Auth0 API integration, transaction management)

``

---

### Prompt 7.2: Accept Invitation Mutation

``

CONTEXT: Invitations are created and Auth0 pre-registers users. After a user sets their password via
Auth0's email and logs in for the first time, they must accept the invitation to complete
onboarding. This mutation handles both first-time users and existing users accepting a second
business invitation.

TASK: Implement the `acceptInvitation` GraphQL mutation.

REQUIREMENTS:

1. Add to schema:

   ```graphql
   type Mutation {
     acceptInvitation(token: String!): AcceptInvitationPayload! @requiresAuth
   }

   type AcceptInvitationPayload {
     success: Boolean!
     businessId: ID!
     roleId: String!
   }
   ```

2. Create resolver: `packages/server/src/modules/auth/resolvers/accept-invitation.resolver.ts`

   Inside a single database transaction:

   a. Look up invitation by token:

   ```sql
   SELECT * FROM accounter_schema.invitations
   WHERE token = $1
     AND accepted_at IS NULL
     AND expires_at > NOW()
   ```

   b. If not found: throw `GraphQLError` with code `TOKEN_INVALID` c. If expired: throw
   `GraphQLError` with code `TOKEN_EXPIRED` d. Determine if this is the caller's first invitation
   acceptance:

   ```sql
   SELECT user_id FROM accounter_schema.business_users
   WHERE auth0_user_id = $1
   LIMIT 1
   ```

   (using `authContext.user.auth0UserId`)

   e. **If first invitation** (no existing auth0_user_id link):
   - Update the pre-created `business_users` row for this invitation:
     ```sql
     UPDATE accounter_schema.business_users
     SET auth0_user_id = $1, updated_at = NOW()
     WHERE user_id = $2
     ```
   - Call `auth0ManagementProvider.unblockUser(invitation.auth0_user_id)`

   f. **If second+ invitation** (existing user adding another business):
   - Insert a new `business_users` row using the caller's existing `user_id` and the invitation's
     `business_id`/`role_id`
   - **No Auth0 unblock needed** (user already active)

   g. Mark invitation as accepted:

   ```sql
   UPDATE accounter_schema.invitations
   SET accepted_at = NOW()
   WHERE id = $1
   ```

   h. INSERT into `audit_logs`:
   - `action: 'INVITATION_ACCEPTED'`, include `auth0_user_id`, `business_id`, `role_id`

   i. Return `{ success: true, businessId, roleId }`

3. Error handling:
   - Invalid/expired/already-used token: appropriate error codes
   - Auth0 unblock failure: rollback transaction, return error

4. Write tests:
   - First-time acceptance: `auth0_user_id` linked, Auth0 user unblocked
   - Second invitation: new `business_users` row added, no Auth0 unblock call
   - Expired token rejected with `TOKEN_EXPIRED`
   - Invalid token rejected with `TOKEN_INVALID`
   - Already-accepted token rejected
   - Unauthenticated user attempting acceptance gets `UNAUTHENTICATED`
   - Audit log entry created correctly

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules/auth/auth.graphql`
- New: `packages/server/src/modules/auth/resolvers/accept-invitation.resolver.ts`
- Tests: `packages/server/src/modules/auth/__tests__/accept-invitation.test.ts`
- All tests passing

RISK: Medium (multi-step transaction with Auth0 side effects)

``

---

### Prompt 7.3: Invitation Cleanup Background Job

``

CONTEXT: Invitations expire after 7 days. When expired invitations are never accepted, the
corresponding blocked Auth0 users sit in the Auth0 tenant unused. Without cleanup, Auth0 user quotas
fill up and abandoned records accumulate.

TASK: Create a scheduled background job that deletes expired invitations and their associated
blocked Auth0 accounts.

REQUIREMENTS:

1. Create job: `packages/server/src/jobs/cleanup-expired-invitations.ts`

   ```typescript
   export async function cleanupExpiredInvitations(
     db: DBProvider,
     auth0: Auth0ManagementProvider,
     logger: Logger
   ): Promise<{ deleted: number; errors: number }> {
     const client = await db.pool.connect()
     let deleted = 0
     let errors = 0

     try {
       // Fetch all expired, unaccepted invitations
       const { rows: expired } = await client.query<{
         id: string
         auth0_user_id: string | null
         auth0_user_created: boolean
         user_id: string
       }>(
         `SELECT id, auth0_user_id, auth0_user_created, user_id
          FROM accounter_schema.invitations
          WHERE accepted_at IS NULL
            AND expires_at < NOW()`
       )

       for (const invitation of expired) {
         try {
           // Delete blocked Auth0 user if one was created
           if (invitation.auth0_user_created && invitation.auth0_user_id) {
             await auth0.deleteUser(invitation.auth0_user_id)
           }

           // Delete the orphaned business_users row (auth0_user_id IS NULL = never activated)
           await client.query(
             `DELETE FROM accounter_schema.business_users
              WHERE user_id = $1 AND auth0_user_id IS NULL`,
             [invitation.user_id]
           )

           // Delete the invitation record
           await client.query('DELETE FROM accounter_schema.invitations WHERE id = $1', [
             invitation.id
           ])

           // Log to audit_logs (system action — no user_id)
           await client.query(
             `INSERT INTO accounter_schema.audit_logs (action, entity, entity_id, details)
              VALUES ('INVITATION_EXPIRED_CLEANUP', 'Invitation', $1, $2)`,
             [invitation.id, JSON.stringify({ auth0_user_id: invitation.auth0_user_id })]
           )

           deleted++
         } catch (err) {
           // Log error but continue cleanup
           logger.error('Failed to cleanup invitation', { invitationId: invitation.id, err })
           errors++
         }
       }
     } finally {
       client.release()
     }

     return { deleted, errors }
   }
   ```

2. Schedule the job to run daily (use a cron-compatible scheduler or a simple setInterval for
   lighter setups):

   ```typescript
   // packages/server/src/index.ts
   import { cleanupExpiredInvitations } from './jobs/cleanup-expired-invitations.js'

   // Schedule: daily at 02:00 UTC
   scheduleJob('0 2 * * *', async () => {
     const result = await cleanupExpiredInvitations(dbProvider, auth0Provider, logger)
     logger.info('Invitation cleanup complete', result)
   })
   ```

3. Expose a one-off run script for manual triggering:
   `packages/server/src/scripts/run-invitation-cleanup.ts`

4. Write tests:
   - Expired invitations are deleted
   - Associated Auth0 users deleted via Management API (mock)
   - Orphaned `business_users` rows cleaned up
   - Accepted invitations are NOT deleted
   - Non-expired invitations are NOT deleted
   - Auth0 API errors are logged but do not abort the entire job
   - Audit log entries created for each cleaned invitation

EXPECTED OUTPUT:

- New: `packages/server/src/jobs/cleanup-expired-invitations.ts`
- New: `packages/server/src/scripts/run-invitation-cleanup.ts`
- Updated: `packages/server/src/index.ts` (job scheduled)
- Tests: `packages/server/src/jobs/__tests__/cleanup-expired-invitations.test.ts`
- All tests passing

RISK: Low (background job, non-critical path; cleanup errors are logged not re-thrown)

``

---

### Prompt 7.4: Audit Provider

``

CONTEXT: Critical auth events (invitation creation, acceptance, API key operations) currently write
audit logs inline within mutations. As the number of audited events grows, centralizing this logic
reduces duplication and ensures consistent log structure.

TASK: Create a typed `AuditProvider` and migrate all existing audit log writes to use it.

REQUIREMENTS:

1. Define audit event types: `packages/server/src/modules/auth/types/audit-events.ts`

   ```typescript
   export type AuditAction =
     | 'INVITATION_CREATED'
     | 'INVITATION_ACCEPTED'
     | 'INVITATION_EXPIRED_CLEANUP'
     | 'API_KEY_CREATED'
     | 'API_KEY_REVOKED'
     | 'USER_LOGIN'
     | 'USER_ROLE_CHANGED'

   export interface AuditEvent {
     businessId?: string
     userId?: string
     auth0UserId?: string
     action: AuditAction
     entity?: string
     entityId?: string
     details?: Record<string, unknown>
     ipAddress?: string
   }
   ```

2. Create provider: `packages/server/src/modules/auth/providers/audit.provider.ts`

   ```typescript
   @Injectable({ scope: Scope.Operation })
   export class AuditProvider {
     constructor(private db: TenantAwareDBClient) {}

     async log(event: AuditEvent): Promise<void> {
       await this.db.query(
         `INSERT INTO accounter_schema.audit_logs
          (business_id, user_id, auth0_user_id, action, entity, entity_id, details, ip_address)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
         [
           event.businessId ?? null,
           event.userId ?? null,
           event.auth0UserId ?? null,
           event.action,
           event.entity ?? null,
           event.entityId ?? null,
           event.details ? JSON.stringify(event.details) : null,
           event.ipAddress ?? null
         ]
       )
     }
   }
   ```

3. Register `AuditProvider` in the auth module providers.

4. Migrate existing inline audit log writes in `create-invitation.resolver.ts` and
   `accept-invitation.resolver.ts` to use `AuditProvider`.

5. Inject `AuditProvider` into the invitation cleanup job.

6. Write tests:
   - `log()` correctly inserts a row with all fields
   - Nullable fields default to NULL
   - JSONB details serialized correctly
   - All audit writes in resolvers/jobs use `AuditProvider` (no raw queries for audit_logs)

EXPECTED OUTPUT:

- New: `packages/server/src/modules/auth/types/audit-events.ts`
- New: `packages/server/src/modules/auth/providers/audit.provider.ts`
- Updated: All files that previously wrote to `audit_logs` directly (use `AuditProvider` instead)
- Tests: `packages/server/src/modules/auth/providers/__tests__/audit.provider.test.ts`
- All tests passing

RISK: Low (provider extraction, no logic changes)

``

---

## Phase 7 Complete - Invitation Flow Functional

**Achievement**: Full pre-registration invitation flow with Auth0 integration

**Critical Validation**:

- ✅ Business owners can invite users via Auth0 pre-registration
- ✅ Auth0 sends password setup emails automatically
- ✅ First-time users: Auth0 account unblocked on invitation acceptance
- ✅ Existing users: additional business linked without new Auth0 account
- ✅ Expired invitations cleaned up automatically (daily job)
- ✅ All security events audited centrally via `AuditProvider`

---

## Phase 8: API Key Management

### Prompt 8.1: API Key Generation Mutation

``

CONTEXT: The `api_keys` table was created in Phase 1 and the `authPlugin` already extracts
`X-API-Key` headers (Phase 2.2). What's missing is the GraphQL interface for creating and managing
API keys, and the server-side logic for authenticating requests that use them.

TASK: Implement the `generateApiKey` GraphQL mutation.

REQUIREMENTS:

1. Add to schema:

   ```graphql
   type Mutation {
     generateApiKey(name: String!, roleId: String!): GenerateApiKeyPayload!
       @requiresRole(role: "business_owner")
   }

   type GenerateApiKeyPayload {
     apiKey: String! # Plaintext — only shown once
     record: ApiKey!
   }

   type ApiKey {
     id: ID!
     name: String!
     roleId: String!
     lastUsedAt: DateTime
     createdAt: DateTime!
   }
   ```

2. Create resolver: `packages/server/src/modules/auth/resolvers/generate-api-key.resolver.ts`

   ```typescript
   import { randomBytes, createHash } from 'crypto'

   // In resolver:
   // 1. Validate roleId (must NOT be 'business_owner'; API keys are for automation roles)
   const ALLOWED_API_KEY_ROLES = ['scraper', 'accountant', 'employee']
   if (!ALLOWED_API_KEY_ROLES.includes(roleId)) {
     throw new GraphQLError('business_owner role cannot be assigned to API keys', {
       extensions: { code: 'INVALID_ARGUMENT' }
     })
   }

   // 2. Generate 64-byte key (128 hex chars)
   const plaintextKey = randomBytes(64).toString('hex')

   // 3. Hash with SHA-256 for storage
   const keyHash = createHash('sha256').update(plaintextKey).digest('hex')

   // 4. Insert into api_keys
   await db.query(
     `INSERT INTO accounter_schema.api_keys (business_id, role_id, key_hash, name)
      VALUES ($1, $2, $3, $4)
      RETURNING id, name, role_id, created_at`,
     [authContext.tenant.businessId, roleId, keyHash, name]
   )

   // 5. Audit log
   await auditProvider.log({ action: 'API_KEY_CREATED', entity: 'ApiKey', entityId: record.id })

   // 6. Return plaintext key + record (key shown ONCE)
   return { apiKey: plaintextKey, record }
   ```

3. Write tests:
   - business_owner can generate API key
   - Plaintext key is 128 hex characters
   - SHA-256 hash stored in database (not plaintext)
   - `business_owner` roleId rejected
   - API key returned only in the response (not stored in plaintext anywhere)
   - Audit log entry created

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules/auth/auth.graphql`
- New: `packages/server/src/modules/auth/resolvers/generate-api-key.resolver.ts`
- Tests: `packages/server/src/modules/auth/__tests__/generate-api-key.test.ts`
- All tests passing

RISK: Low (isolated mutation, no side effects beyond DB insert)

``

---

### Prompt 8.2: API Key Authentication (Server-Side)

``

CONTEXT: API keys can now be generated. The `authPlugin` already extracts `X-API-Key` from headers
as `rawAuth.authType === 'apiKey'`. The `AuthContextProvider.getAuthContext()` currently returns
`null` for API key requests (placeholder from Phase 2.4). This prompt implements the API key
authentication path.

TASK: Add API key verification to `AuthContextProvider` so that requests using `X-API-Key: <key>`
receive a properly populated `AuthContext`.

REQUIREMENTS:

1. Update `packages/server/src/modules/auth/providers/auth-context.provider.ts`:

   Add handling for `rawAuth.authType === 'apiKey'` inside `getAuthContext()`:

   ```typescript
   if (rawAuth.authType === 'apiKey' && rawAuth.token) {
     return this.resolveApiKeyContext(rawAuth.token)
   }

   private async resolveApiKeyContext(plaintextKey: string): Promise<AuthContext | null> {
     const keyHash = createHash('sha256').update(plaintextKey).digest('hex')

     const { rows } = await this.db.query<{
       id: string
       business_id: string
       role_id: string
     }>(
       `SELECT id, business_id, role_id
        FROM accounter_schema.api_keys
        WHERE key_hash = $1
          AND revoked_at IS NULL`,
       [keyHash]
     )

     if (!rows.length) return null

     const apiKey = rows[0]

     // Update last_used_at (hourly granularity to prevent write amplification)
     await this.db.query(
       `UPDATE accounter_schema.api_keys
        SET last_used_at = NOW()
        WHERE id = $1
          AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 hour')`,
       [apiKey.id]
     )

     return {
       authType: 'apiKey',
       tenant: { businessId: apiKey.business_id },
       user: {
         userId: `api-key:${apiKey.id}`, // Synthetic userId for audit logging
         auth0UserId: null,
         roleId: apiKey.role_id,
         permissions: [],
         emailVerified: true,
         permissionsVersion: 0
       }
     }
   }
   ```

2. Ensure the existing JWT path remains unchanged.

3. Write tests:
   - Valid API key returns `AuthContext` with `authType: 'apiKey'`
   - Valid API key populates `tenant.businessId` and `user.roleId`
   - Invalid API key (wrong hash) returns `null`
   - Revoked API key (`revoked_at IS NOT NULL`) returns `null`
   - `last_used_at` updated on first use
   - `last_used_at` NOT updated within the same hour (throttle check)

4. Write integration tests:
   - GraphQL query with `X-API-Key: <valid-key>` returns 200 and correct data
   - GraphQL query with `X-API-Key: <invalid-key>` returns UNAUTHENTICATED
   - RLS enforced (API key can only access its assigned business data)
   - Scraper role cannot invoke `createInvitation` (gets FORBIDDEN)

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules/auth/providers/auth-context.provider.ts`
- Tests: `packages/server/src/modules/auth/providers/__tests__/api-key-auth.test.ts`
- All tests passing

RISK: Low (extending existing provider, JWT path unchanged)

``

---

### Prompt 8.3: API Key Management Mutations & Scraper Integration Test

``

CONTEXT: API keys can be generated (Prompt 8.1) and used for authentication (Prompt 8.2). This
prompt adds the management interface (list, revoke), validates the full scraper workflow end-to-end,
and adds last-used tracking for audit visibility.

TASK: Implement `listApiKeys`, `revokeApiKey` mutations and a full scraper integration test.

REQUIREMENTS:

1. Add to schema:

   ```graphql
   type Query {
     listApiKeys: [ApiKey!]! @requiresRole(role: "business_owner")
   }

   type Mutation {
     revokeApiKey(id: ID!): Boolean! @requiresRole(role: "business_owner")
   }
   ```

2. Create resolvers:

   **listApiKeys**:

   ```typescript
   // Returns all active (not revoked) api_keys for the authenticated business
   SELECT id, name, role_id, last_used_at, created_at
   FROM accounter_schema.api_keys
   WHERE revoked_at IS NULL
   ORDER BY created_at DESC
   ```

   **revokeApiKey**:

   ```typescript
   // Soft-delete: set revoked_at, do NOT hard-delete (preserve audit trail)
   UPDATE accounter_schema.api_keys
   SET revoked_at = NOW()
   WHERE id = $1
   // RLS ensures the key belongs to the authenticated business
   ```

   Then write audit log: `action: 'API_KEY_REVOKED'`.

3. Full scraper integration test (`packages/server/src/__tests__/scraper-integration.test.ts`):

   ```typescript
   describe('Scraper Role E2E', () => {
     let apiKey: string

     beforeAll(async () => {
       // business_owner generates API key with scraper role
       const result = await graphql(app, {
         query: GENERATE_API_KEY,
         variables: { name: 'Test Scraper', roleId: 'scraper' },
         authContext: businessOwnerContext
       })
       apiKey = result.data.generateApiKey.apiKey
     })

     it('scraper can insert a transaction', async () => {
       const result = await graphql(app, {
         query: INSERT_TRANSACTION,
         variables: { input: validTransaction },
         headers: { 'X-API-Key': apiKey }
       })
       expect(result.errors).toBeUndefined()
     })

     it('scraper cannot create an invitation', async () => {
       const result = await graphql(app, {
         query: CREATE_INVITATION,
         variables: { email: 'new@example.com', roleId: 'employee' },
         headers: { 'X-API-Key': apiKey }
       })
       expect(result.errors?.[0]?.extensions?.code).toBe('FORBIDDEN')
     })

     it('scraper cannot access another business data', async () => {
       // Use the same API key but verify RLS blocks cross-tenant access
       const result = await graphql(app, {
         query: GET_CHARGES,
         headers: { 'X-API-Key': apiKey }
       })
       // Should return only the scraper's business charges (empty for test business)
       expect(result.data.charges).toEqual([])
     })

     it('business_owner can revoke the API key', async () => {
       const result = await graphql(app, {
         query: REVOKE_API_KEY,
         variables: { id: apiKeyId },
         authContext: businessOwnerContext
       })
       expect(result.data.revokeApiKey).toBe(true)

       // Subsequent use of revoked key returns UNAUTHENTICATED
       const after = await graphql(app, {
         query: INSERT_TRANSACTION,
         variables: { input: validTransaction },
         headers: { 'X-API-Key': apiKey }
       })
       expect(after.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED')
     })
   })
   ```

EXPECTED OUTPUT:

- New: `packages/server/src/modules/auth/resolvers/list-api-keys.resolver.ts`
- New: `packages/server/src/modules/auth/resolvers/revoke-api-key.resolver.ts`
- New: `packages/server/src/__tests__/scraper-integration.test.ts`
- Tests: `packages/server/src/modules/auth/__tests__/api-key-management.test.ts`
- All tests passing

RISK: Low (CRUD mutations; integration test catches regressions)

``

---

## Phase 8 Complete - API Key Management Functional

**Achievement**: Full API key lifecycle from generation to revocation, with scraper role validated

**Critical Validation**:

- ✅ API keys generated securely (SHA-256 hash stored, plaintext shown once)
- ✅ API key authentication works end-to-end (X-API-Key → AuthContext → RLS)
- ✅ Scraper role limited to transaction insertion (FORBIDDEN on all other mutations)
- ✅ RLS enforced for API key requests (cross-tenant access blocked)
- ✅ Revoked keys immediately rejected (soft-delete with `revoked_at`)
- ✅ `last_used_at` tracked for audit visibility

---

## Phase 9: Frontend Enhancement (Auth0 Features)

**Note**: Core Auth0 login integration was completed in Phase 4, Step 4.6 (zero-downtime
requirement). This phase adds enhanced auth features and user experience improvements.

### Prompt 9.1: Protected Routes Component

``

CONTEXT: The Auth0 SDK is installed and the login/callback flows work (Phase 4.6). Currently there
is no client-side guard preventing unauthenticated users from navigating directly to `/charges` or
other app routes. This prompt adds a reusable `ProtectedRoute` wrapper.

TASK: Create a `ProtectedRoute` component and wrap all authenticated app routes.

REQUIREMENTS:

1. Create `packages/client/src/components/protected-route.tsx`:

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { Navigate, useLocation } from 'react-router-dom'
   import type { ReactElement, ReactNode } from 'react'

   interface Props {
     children: ReactNode
   }

   export function ProtectedRoute({ children }: Props): ReactElement {
     const { isAuthenticated, isLoading } = useAuth0()
     const location = useLocation()

     if (isLoading) {
       return (
         <div className="flex items-center justify-center h-screen">
           <div className="text-muted-foreground">Loading...</div>
         </div>
       )
     }

     if (!isAuthenticated) {
       // Preserve the attempted path so we can redirect back after login
       return <Navigate to="/login" state={{ returnTo: location.pathname }} replace />
     }

     return <>{children}</>
   }
   ```

2. Wrap all protected routes in the router configuration:

   ```typescript
   // packages/client/src/router/index.tsx
   {
     path: '/charges',
     element: <ProtectedRoute><ChargesPage /></ProtectedRoute>
   },
   {
     path: '/invoices',
     element: <ProtectedRoute><InvoicesPage /></ProtectedRoute>
   }
   // ... all other app routes except /login, /auth/callback
   ```

3. Update the login page to respect the `returnTo` state:

   ```typescript
   const location = useLocation()
   const returnTo = (location.state as { returnTo?: string })?.returnTo ?? ROUTES.HOME

   // After Auth0 login:
   loginWithRedirect({ appState: { returnTo } })
   ```

4. Update `AuthCallbackPage` to use `appState.returnTo` (likely already done in Phase 4.6 — verify).

5. Write tests:
   - Unauthenticated user visiting `/charges` is redirected to `/login`
   - Redirect preserves the `returnTo` path
   - Authenticated user can access protected routes
   - Loading state renders spinner (not redirect)

EXPECTED OUTPUT:

- New: `packages/client/src/components/protected-route.tsx`
- Updated: Router configuration (all app routes wrapped)
- Updated: Login page (uses `returnTo` from state)
- Tests: `packages/client/src/components/__tests__/protected-route.test.tsx`
- All tests passing

RISK: Low (pure UX improvement, no backend changes)

``

---

### Prompt 9.2: Enhanced Error Handling

``

CONTEXT: When Auth0 returns errors (access denied, network failure), the callback page currently
shows a generic error. Users need actionable, friendly messages.

TASK: Add detailed error handling to the callback page and retry logic for transient network
failures.

REQUIREMENTS:

1. Create error message mapping in `packages/client/src/lib/auth0-errors.ts`:

   ```typescript
   export const AUTH0_ERROR_MESSAGES: Record<string, string> = {
     access_denied: 'Login was cancelled or permissions were not granted.',
     unauthorized: 'Invalid email or password. Please try again.',
     too_many_attempts: 'Too many login attempts. Your account is temporarily blocked.',
     consent_required: 'Additional permissions are required to continue.',
     login_required: 'Please log in to continue.',
     invalid_token: 'Your session has expired. Please log in again.'
   }

   export function getAuth0ErrorMessage(error: Error & { error?: string }): string {
     if (error.error && AUTH0_ERROR_MESSAGES[error.error]) {
       return AUTH0_ERROR_MESSAGES[error.error]
     }
     if (error.message?.includes('network')) {
       return 'Network error — please check your connection and try again.'
     }
     return 'An unexpected error occurred. Please try again.'
   }
   ```

2. Update `AuthCallbackPage` to use the mapping and add a retry button:

   ```typescript
   if (error) {
     const message = getAuth0ErrorMessage(error)
     return (
       <div className="flex items-center justify-center h-screen">
         <div className="text-center max-w-sm space-y-4">
           <h1 className="text-2xl font-bold">Login Failed</h1>
           <p className="text-muted-foreground">{message}</p>
           <div className="flex gap-2 justify-center">
             <Button onClick={() => loginWithRedirect()}>Try Again</Button>
             <Button variant="outline" onClick={() => navigate('/login')}>
               Back to Login
             </Button>
           </div>
         </div>
       </div>
     )
   }
   ```

3. Add login page error display (query param `?error=`):

   ```typescript
   const errorParam = new URLSearchParams(location.search).get('error')
   // Display decoded error_param if present
   ```

4. Write tests:
   - Each `AUTH0_ERROR_MESSAGES` key maps to a human-readable string
   - `getAuth0ErrorMessage` returns generic message for unknown errors
   - Callback page renders error state with retry button
   - Retry button calls `loginWithRedirect`

EXPECTED OUTPUT:

- New: `packages/client/src/lib/auth0-errors.ts`
- Updated: `packages/client/src/components/screens/auth-callback.tsx`
- Updated: `packages/client/src/components/login-page.tsx` (error display)
- Tests: `packages/client/src/lib/__tests__/auth0-errors.test.ts`
- All tests passing

RISK: Low (UI enhancement, no backend changes)

``

---

### Prompt 9.3: User Profile Display

``

CONTEXT: After login, users have no visible indication of who is logged in or what role they have.
Adding a user menu to the app header improves trust and usability.

TASK: Create a user profile dropdown in the app header with logout and role display.

REQUIREMENTS:

1. Create `packages/client/src/components/user-menu.tsx`:

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
   import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'

   export function UserMenu(): ReactElement | null {
     const { user, logout, isAuthenticated } = useAuth0()

     if (!isAuthenticated || !user) return null

     const initials = user.name
       ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
       : user.email?.[0]?.toUpperCase() ?? '?'

     return (
       <DropdownMenu>
         <DropdownMenuTrigger asChild>
           <button className="flex items-center gap-2 rounded-full">
             <Avatar className="h-8 w-8">
               <AvatarImage src={user.picture} alt={user.name ?? user.email} />
               <AvatarFallback>{initials}</AvatarFallback>
             </Avatar>
           </button>
         </DropdownMenuTrigger>
         <DropdownMenuContent align="end">
           <div className="px-3 py-2 text-sm">
             <p className="font-medium">{user.name ?? user.email}</p>
             <p className="text-muted-foreground text-xs">{user.email}</p>
           </div>
           <DropdownMenuItem
             onClick={() => logout({ logoutParams: { returnTo: window.location.origin + '/login' } })}
           >
             Log Out
           </DropdownMenuItem>
         </DropdownMenuContent>
       </DropdownMenu>
     )
   }
   ```

2. Add `UserMenu` to the existing app header/navbar component.

3. Write tests:
   - `UserMenu` renders null when not authenticated
   - Avatar shows image when `user.picture` available
   - Avatar shows initials when no picture
   - Dropdown shows name and email
   - Logout button calls `logout()` with correct `returnTo`

EXPECTED OUTPUT:

- New: `packages/client/src/components/user-menu.tsx`
- Updated: App header/navbar component
- Tests: `packages/client/src/components/__tests__/user-menu.test.tsx`
- All tests passing

RISK: Low (additive UI component)

``

---

### Prompt 9.4: Enhanced Token Management

``

CONTEXT: The Urql client sends Auth0 tokens in requests (Phase 4.6). When tokens expire (15 min) or
requests fail with UNAUTHENTICATED, the current implementation may not recover gracefully.

TASK: Harden the Urql client with automatic token refresh and UNAUTHENTICATED error recovery.

REQUIREMENTS:

1. Update `packages/client/src/urql-client.ts` using `@urql/exchange-auth`:

   ```typescript
   import { authExchange } from '@urql/exchange-auth'

   authExchange(async utils => {
     let token: string | null = null

     // Attempt to get initial token silently (uses cache)
     try {
       token = await getAccessTokenSilently()
     } catch {
       token = null
     }

     return {
       addAuthToOperation(operation) {
         if (!token) return operation
         return utils.appendHeaders(operation, { Authorization: `Bearer ${token}` })
       },

       didAuthError(error) {
         // Trigger refresh only on true auth errors (not permission errors)
         return error.graphQLErrors.some(e => e.extensions?.code === 'UNAUTHENTICATED')
       },

       async refreshAuth() {
         try {
           // Force fresh token (bypass cache)
           token = await getAccessTokenSilently({ cacheMode: 'off' })
         } catch {
           // Token refresh failed (likely session expired) → redirect to login
           token = null
           window.location.href = '/login'
         }
       },

       willAuthError({ authState }) {
         return !authState
       }
     }
   })
   ```

2. Install `@urql/exchange-auth` if not already present:

   ```bash
   cd packages/client && yarn add @urql/exchange-auth
   ```

3. Write tests:
   - `addAuthToOperation` adds `Authorization` header when token available
   - `didAuthError` detects `UNAUTHENTICATED` code
   - `refreshAuth` calls `getAccessTokenSilently` with `cacheMode: 'off'`
   - `refreshAuth` redirects to `/login` when token fetch fails
   - Silent token refresh does not interrupt in-flight requests

EXPECTED OUTPUT:

- Updated: `packages/client/src/urql-client.ts`
- Package: `@urql/exchange-auth` added to `packages/client/package.json`
- Tests: `packages/client/src/__tests__/urql-client.test.ts`
- All tests passing

RISK: Low (improves error recovery; fallback redirects to login)

``

---

### Prompt 9.5: Logout Flow Enhancement

``

CONTEXT: Logout needs to clear Auth0 session state AND local application state (Urql cache, any
local storage items from legacy auth).

TASK: Implement a complete, reliable logout flow.

REQUIREMENTS:

1. Create a `useLogout` hook: `packages/client/src/hooks/use-logout.ts`

   ```typescript
   import { useAuth0 } from '@auth0/auth0-react'
   import { useClient } from 'urql'

   export function useLogout() {
     const { logout } = useAuth0()
     const urqlClient = useClient()

     return async () => {
       // 1. Clear any legacy auth tokens
       localStorage.removeItem('legacyAuthToken')
       sessionStorage.clear()

       // 2. Reset Urql cache (prevents stale data after logout)
       urqlClient.resetStore?.()

       // 3. Auth0 logout (clears Auth0 session + redirects)
       await logout({
         logoutParams: {
           returnTo: `${window.location.origin}/login`
         }
       })
     }
   }
   ```

2. Replace all direct `logout()` calls across the codebase with `useLogout()`:

   ```bash
   rg "useAuth0\(\)" packages/client/src --include="*.tsx" -l \
     | xargs grep -l "logout"
   ```

3. Write tests:
   - `useLogout` clears `legacyAuthToken` from localStorage
   - `useLogout` calls `urqlClient.resetStore()`
   - `useLogout` calls Auth0 `logout` with correct `returnTo`

EXPECTED OUTPUT:

- New: `packages/client/src/hooks/use-logout.ts`
- Updated: All components that call `logout()` (use `useLogout` hook instead)
- Tests: `packages/client/src/hooks/__tests__/use-logout.test.ts`
- All tests passing

RISK: Low (encapsulates existing logout logic)

``

---

### Prompt 9.6: Invitation Acceptance UI Flow

``

CONTEXT: The backend accepts invitations (Phase 7.2). Users receive invitation emails from Auth0
(via password setup), set their password, and are redirected to the application. The frontend needs
an `/accept-invitation/:token` page to complete the flow.

TASK: Create the invitation acceptance UI flow.

REQUIREMENTS:

1. Create `packages/client/src/components/screens/accept-invitation.tsx`:

   ```typescript
   import { useParams, useNavigate } from 'react-router-dom'
   import { useAuth0 } from '@auth0/auth0-react'
   import { useMutation } from 'urql'
   import { ACCEPT_INVITATION_MUTATION } from '@/graphql/mutations'

   export function AcceptInvitationPage(): ReactElement {
     const { token } = useParams<{ token: string }>()
     const { isAuthenticated, isLoading, loginWithRedirect } = useAuth0()
     const navigate = useNavigate()
     const [{ fetching, error }, acceptInvitation] = useMutation(ACCEPT_INVITATION_MUTATION)

     // Unauthenticated: prompt to log in, preserving the invitation token
     if (!isLoading && !isAuthenticated) {
       return (
         <div className="flex items-center justify-center h-screen">
           <div className="text-center max-w-sm space-y-4">
             <h1 className="text-2xl font-bold">You've been invited!</h1>
             <p className="text-muted-foreground">
               Please log in or create an account to accept this invitation.
             </p>
             <Button
               onClick={() =>
                 loginWithRedirect({
                   appState: { returnTo: `/accept-invitation/${token}` }
                 })
               }
             >
               Login / Create Account
             </Button>
           </div>
         </div>
       )
     }

     const handleAccept = async () => {
       const result = await acceptInvitation({ token })
       if (!result.error) {
         navigate(ROUTES.HOME, { replace: true })
       }
     }

     return (
       <div className="flex items-center justify-center h-screen">
         <div className="text-center max-w-sm space-y-4">
           <h1 className="text-2xl font-bold">Accept Invitation</h1>
           {error && (
             <p className="text-destructive text-sm">
               {error.graphQLErrors?.[0]?.message ?? 'An error occurred'}
             </p>
           )}
           <Button onClick={handleAccept} disabled={fetching}>
             {fetching ? 'Accepting...' : 'Accept Invitation'}
           </Button>
         </div>
       </div>
     )
   }
   ```

2. Add route to router configuration:

   ```typescript
   { path: '/accept-invitation/:token', element: <AcceptInvitationPage /> }
   ```

   Note: Route is NOT wrapped in `ProtectedRoute` — unauthenticated users need to see the login
   prompt.

3. Add `acceptInvitation` mutation GraphQL document:
   `packages/client/src/graphql/mutations/accept-invitation.ts`

4. Write tests:
   - Unauthenticated user sees login prompt (not accept button)
   - Login redirect preserves the invitation token in `appState.returnTo`
   - Authenticated user sees accept button
   - Successful acceptance redirects to `/charges` (ROUTES.HOME)
   - Error message displayed on mutation failure
   - Expired token shows appropriate error (`TOKEN_EXPIRED`)

EXPECTED OUTPUT:

- New: `packages/client/src/components/screens/accept-invitation.tsx`
- New: `packages/client/src/graphql/mutations/accept-invitation.ts`
- Updated: Router configuration
- Tests: `packages/client/src/components/screens/__tests__/accept-invitation.test.tsx`
- All tests passing

RISK: Low (frontend only; backend mutation already implemented in Phase 7.2)

``

---

## Phase 9 Complete - Frontend Fully Integrated

**Achievement**: Complete Auth0 frontend experience with enhanced UX

**Critical Validation**:

- ✅ Protected routes redirect unauthenticated users to login (saving `returnTo`)
- ✅ Auth errors display friendly messages with retry options
- ✅ User menu shows name, avatar, and logout in app header
- ✅ Tokens refresh silently; UNAUTHENTICATED errors trigger re-auth
- ✅ Logout clears all local state before Auth0 session termination
- ✅ Invitation acceptance UI handles both new and existing users

---

## Phase 10: Production Hardening

### Prompt 10.1: Complete Provider Migration (Remaining Modules)

``

CONTEXT: Phase 4.8 migrated `BusinessesProvider` as a pilot. Phase 4.9 migrated
`AdminContextProvider`. Many other providers still inject `DBProvider` directly, bypassing RLS. This
prompt completes the module-by-module migration with ESLint enforcement to prevent regressions.

TASK: Migrate all remaining server providers from `DBProvider` to `TenantAwareDBClient` and verify
RLS is enforced across all queries.

REQUIREMENTS:

1. Run the audit to find remaining `DBProvider` usages in providers:

   ```bash
   rg "DBProvider" packages/server/src/modules --include="*.ts" -l \
     | grep -v "__tests__" | grep -v "migrations" | grep -v "scripts"
   ```

2. Migrate each provider following the established pattern:

   ```typescript
   // BEFORE:
   constructor(private dbProvider: DBProvider) {}
   async getData() {
     return getSomeData.run({ businessId }, this.dbProvider)
   }

   // AFTER:
   constructor(private db: TenantAwareDBClient) {}
   async getData() {
     // No businessId parameter needed — RLS filters automatically
     return getSomeData.run({}, this.db)
   }
   ```

3. Priority order (highest value tables by data sensitivity):
   - `salaries.provider.ts` — HIGH sensitivity
   - `financial-entities.provider.ts`
   - `documents.provider.ts`
   - `ledger-records.provider.ts`
   - `employees.provider.ts`
   - All remaining providers (one PR per module)

4. For each migrated provider:
   - Remove explicit `WHERE owner_id = $1` / `WHERE business_id = $1` clauses (RLS handles it)
   - Remove `businessId` parameters from method signatures where they were only used for filtering
   - Add an integration test verifying cross-tenant isolation

5. Verify ESLint rule still catching regressions:

   ```bash
   # Attempt to import DBProvider in a provider file:
   # Should produce ESLint error:
   # "Providers must inject TenantAwareDBClient for RLS enforcement."
   yarn lint
   ```

6. Final verification — no DBProvider in providers:

   ```bash
   rg "DBProvider" packages/server/src/modules --include="*.ts" \
     | grep -v "__tests__" | grep -v "migrations" | grep -v "scripts"
   # Expected: ZERO matches
   ```

EXPECTED OUTPUT:

- Updated: All remaining provider files (use `TenantAwareDBClient`)
- Tests: Integration tests per module verifying cross-tenant isolation
- ESLint: No new `DBProvider` imports in providers
- All tests passing

VALIDATION:

- Zero `DBProvider` imports in module providers (verified by ESLint and rg)
- All database queries pass through RLS-enforced `TenantAwareDBClient`
- Cross-tenant isolation verified for all migrated providers

RISK: High (touches many files; roll out one module per PR with staging validation)

``

---

### Prompt 10.2: Connection Pool Optimization & Monitoring

``

CONTEXT: With RLS enforced (each request holds a transaction), connection pool sizing is critical.
Under-sized pools cause request queuing; over-sized pools waste resources.

TASK: Right-size the connection pool, add monitoring, and validate under load.

REQUIREMENTS:

1. Update pool configuration in `packages/server/src/modules/app-providers/db.provider.ts`:

   ```typescript
   const pool = new pg.Pool({
     max: parseInt(process.env.PG_POOL_MAX ?? '50'),
     idleTimeoutMillis: 30_000,
     connectionTimeoutMillis: 5_000,
     statement_timeout: 30_000 // 30 second query timeout
   })
   ```

2. Add pool health metrics endpoint (extend existing `healthCheck()`):

   ```typescript
   getPoolStats() {
     return {
       totalCount: this.pool.totalCount,
       idleCount: this.pool.idleCount,
       waitingCount: this.pool.waitingCount,
       utilizationPercent: ((this.pool.totalCount - this.pool.idleCount) / this.pool.totalCount) * 100
     }
   }
   ```

3. Add health check to server:

   ```typescript
   // GET /health
   app.get('/health', async (req, res) => {
     const dbHealthy = await dbProvider.healthCheck()
     const poolStats = dbProvider.getPoolStats()

     res.status(dbHealthy ? 200 : 503).json({
       status: dbHealthy ? 'ok' : 'degraded',
       pool: poolStats,
       timestamp: new Date().toISOString()
     })
   })
   ```

4. Add pool saturation alert (log warning when > 80% utilized):

   ```typescript
   pool.on('connect', () => {
     const stats = dbProvider.getPoolStats()
     if (stats.utilizationPercent > 80) {
       logger.warn('Database pool > 80% utilized', stats)
     }
   })
   ```

5. Run load test to validate pool sizing:

   ```bash
   # Using k6 or similar tool:
   k6 run --vus 100 --duration 2m scripts/load-test.js
   # Success criteria:
   # - p95 latency < 500ms
   # - Zero connection timeout errors
   # - Pool utilization < 80% at peak
   ```

6. Document recommended pool sizes per environment in `.env.example`.

7. Write tests:
   - `getPoolStats()` returns correct counts
   - `/health` returns 200 when pool healthy
   - `/health` returns 503 when pool unavailable

EXPECTED OUTPUT:

- Updated: `packages/server/src/modules/app-providers/db.provider.ts`
- Updated: `packages/server/src/index.ts` (health endpoint)
- New: `scripts/load-test.js`
- Tests: Pool stats and health endpoint tests
- Load test results documented

RISK: Low (monitoring is additive; pool size tune-up is low impact)

``

---

### Prompt 10.3: Rate Limiting

``

CONTEXT: Auth0 protects against credential stuffing on its login endpoint. The application's own
GraphQL mutations (especially invitation creation and API key generation) need local rate limiting
to prevent abuse.

TASK: Implement rate limiting on sensitive mutations using a token-bucket strategy.

REQUIREMENTS:

1. Install rate limiting library:

   ```bash
   cd packages/server && yarn add rate-limiter-flexible
   ```

2. Create rate limiter configurations: `packages/server/src/plugins/rate-limit-plugin.ts`

   ```typescript
   import { RateLimiterMemory } from 'rate-limiter-flexible'

   const limiters = {
     createInvitation: new RateLimiterMemory({
       points: 10, // 10 invitations
       duration: 3600 // per hour
     }),
     generateApiKey: new RateLimiterMemory({
       points: 5, // 5 API keys
       duration: 3600 // per hour
     }),
     acceptInvitation: new RateLimiterMemory({
       points: 10,
       duration: 3600
     })
   }

   export function checkRateLimit(mutation: keyof typeof limiters, key: string): Promise<void> {
     const limiter = limiters[mutation]
     return limiter
       .consume(key)
       .then(() => undefined)
       .catch(() => {
         throw new GraphQLError('Rate limit exceeded. Please try again later.', {
           extensions: {
             code: 'RATE_LIMITED',
             retryAfter: 3600
           }
         })
       })
   }
   ```

3. Integrate into relevant resolvers:

   ```typescript
   // create-invitation.resolver.ts
   const clientIp = context.request.headers.get('x-forwarded-for') ?? 'unknown'
   await checkRateLimit('createInvitation', `${authContext.tenant.businessId}:${clientIp}`)
   ```

4. For production with multiple server instances, switch to Redis-backed limiter:

   ```typescript
   // Opt-in via REDIS_URL env var
   import { RateLimiterRedis } from 'rate-limiter-flexible'
   ```

5. Write tests:
   - First 10 requests succeed
   - 11th request throws `RATE_LIMITED`
   - Rate limit keyed per business AND IP
   - Error includes `retryAfter` extension

EXPECTED OUTPUT:

- New: `packages/server/src/plugins/rate-limit-plugin.ts`
- Updated: `create-invitation.resolver.ts`, `generate-api-key.resolver.ts`,
  `accept-invitation.resolver.ts`
- Tests: `packages/server/src/plugins/__tests__/rate-limit.test.ts`
- All tests passing

RISK: Low (additive protection; library handles all state)

``

---

### Prompt 10.4: Audit Log Query Interface

``

CONTEXT: The `audit_logs` table records all security events. Business owners need a GraphQL
interface to query their audit log for compliance and security monitoring.

TASK: Implement a paginated `auditLogs` query and (optionally) a simple UI page.

REQUIREMENTS:

1. Add to schema:

   ```graphql
   type Query {
     auditLogs(
       action: String
       userId: ID
       from: DateTime
       to: DateTime
       limit: Int = 50
       offset: Int = 0
     ): AuditLogConnection! @requiresRole(role: "business_owner")
   }

   type AuditLogConnection {
     nodes: [AuditLog!]!
     totalCount: Int!
   }

   type AuditLog {
     id: ID!
     action: String!
     entity: String
     entityId: String
     details: JSON
     ipAddress: String
     createdAt: DateTime!
   }
   ```

2. Create resolver: `packages/server/src/modules/auth/resolvers/audit-logs.resolver.ts`

   ```typescript
   // RLS ensures records are scoped to the authenticated business automatically
   SELECT id, action, entity, entity_id, details, ip_address, created_at
   FROM accounter_schema.audit_logs
   WHERE ($1::text IS NULL OR action = $1)
     AND ($2::uuid IS NULL OR user_id = $2)
     AND ($3::timestamptz IS NULL OR created_at >= $3)
     AND ($4::timestamptz IS NULL OR created_at <= $4)
   ORDER BY created_at DESC
   LIMIT $5 OFFSET $6
   ```

3. (Optional) Create a minimal audit log page in the client:
   `packages/client/src/components/screens/audit-logs-page.tsx`

4. Write tests:
   - business_owner can query audit logs
   - employee cannot query audit logs (FORBIDDEN)
   - Results filtered by action, userId, date range correctly
   - RLS ensures only the authenticated business's logs returned
   - Pagination (limit/offset) works correctly

EXPECTED OUTPUT:

- Updated: Schema file (auditLogs query)
- New: `packages/server/src/modules/auth/resolvers/audit-logs.resolver.ts`
- Optional: `packages/client/src/components/screens/audit-logs-page.tsx`
- Tests: `packages/server/src/modules/auth/__tests__/audit-logs.test.ts`
- All tests passing

RISK: Low (read-only query, RLS prevents cross-tenant access)

``

---

### Prompt 10.5: Security Hardening Checklist

``

CONTEXT: The system is fully operational. Before declaring production-ready, perform a systematic
security audit against the OWASP Top 10 and Auth0-specific risks.

TASK: Execute the security hardening checklist and fix any gaps found.

REQUIREMENTS:

Work through each item. Document findings in `docs/operations/security-audit.md`.

**Auth0 Configuration**:

- [ ] RS256 algorithm enforced (check tenant settings)
- [ ] Access token lifetime: 15 minutes (900 seconds)
- [ ] Refresh token rotation enabled
- [ ] Refresh token absolute expiration: 7 days
- [ ] Callback URLs allowlist uses HTTPS in production (no `http://` in prod)
- [ ] MFA available via Auth0 settings (enable at tenant level)
- [ ] Auth0 tenant attack protection enabled (brute force protection, anomaly detection)

**API & Transport**:

- [ ] HTTPS enforced in production (HSTS header present)
- [ ] CORS configured to allowlist specific origins (not `*`)
- [ ] `X-Content-Type-Options: nosniff` header present
- [ ] `X-Frame-Options: DENY` header present
- [ ] CSP header configured

**Database & RLS**:

- [ ] RLS enabled and tested on ALL tenant tables (run full RLS integration test suite)
- [ ] Zero `DBProvider` direct imports in module providers (ESLint rule active)
- [ ] `api_keys.key_hash` stores SHA-256 hash only (no plaintext)
- [ ] `invitations.token` is 64 cryptographically random characters

**GraphQL**:

- [ ] All mutations have at least `@requiresAuth`
- [ ] Query depth limiting enabled (prevent deeply nested malicious queries)
- [ ] Introspection disabled in production
- [ ] Error messages do not leak internals (`"Internal server error"` not stack traces)

**Application**:

- [ ] SQL injection impossible (verify ALL queries use parameterized statements — no string
      interpolation)
- [ ] Auth0 Management API credentials in environment variables (not in code)
- [ ] No secrets in git history (`git log -S "secret"` returns nothing sensitive)
- [ ] Dependencies audited (`yarn audit` returns no critical vulnerabilities)
- [ ] Invitation cleanup job scheduled and verified running

**Fixes**: For each failed item, create a fix and re-validate.

EXPECTED OUTPUT:

- New: `docs/operations/security-audit.md` (findings and resolutions)
- Fixes for any gaps discovered
- All checklist items resolved

RISK: None (audit only; fixes are targeted)

``

---

### Prompt 10.6: Performance Baseline & Ongoing Monitoring

``

CONTEXT: The system is security-hardened. Establishing a performance baseline now allows early
detection of regressions as new features are added.

TASK: Measure baseline performance metrics, set up monitoring alerts, and document SLOs.

REQUIREMENTS:

1. Establish baseline via load test (`scripts/load-test.ts` or k6):

   | Scenario                          | Expected p95 |
   | --------------------------------- | ------------ |
   | List charges (authenticated)      | < 100ms      |
   | createInvitation (Auth0 API call) | < 1000ms     |
   | acceptInvitation (Auth0 API call) | < 1000ms     |
   | JWT verification (cached JWKS)    | < 10ms       |
   | API key lookup                    | < 30ms       |
   | RLS overhead vs non-RLS           | < 20% slower |

2. Add server-side timing logs:

   ```typescript
   // Log slow queries (> 200ms) to identify bottlenecks
   pool.on('query', query => {
     const start = Date.now()
     query.on('end', () => {
       const duration = Date.now() - start
       if (duration > 200) {
         logger.warn('Slow query detected', { duration, query: query.text })
       }
     })
   })
   ```

3. Add GraphQL operation timing middleware:

   ```typescript
   // Track per-operation performance in server logs
   onExecute: ({ args }) => ({
     onExecuteDone: ({ result }) => {
       const duration = Date.now() - start
       logger.info('GraphQL operation', {
         operation: args.document.definitions[0].name?.value,
         duration,
         errors: result.errors?.length ?? 0
       })
     }
   })
   ```

4. Set up monitoring alerts (documentation for whichever APM is in use):
   - Alert if p95 latency > 500ms for 5 consecutive minutes
   - Alert if error rate > 1% over 5 minutes
   - Alert if pool utilization > 80% for 2 consecutive minutes
   - Alert if Auth0 JWT verification failure rate > 0.1%

5. Document Service Level Objectives (SLOs) in `docs/operations/slos.md`:

   ```markdown
   ## Service Level Objectives

   | Metric                    | SLO     |
   | ------------------------- | ------- |
   | API availability          | 99.9%   |
   | p95 query latency         | < 500ms |
   | Authentication error rate | < 0.1%  |
   | Zero cross-tenant leaks   | 100%    |
   ```

6. Write tests:
   - Timing log fires for queries > 200ms (mock slow query)
   - Pool stats endpoint reflects actual pool state
   - Load test passes defined thresholds

EXPECTED OUTPUT:

- New: `docs/operations/slos.md`
- Updated: `packages/server/src/modules/app-providers/db.provider.ts` (slow query logging)
- Updated: `packages/server/src/index.ts` (operation timing middleware)
- New: `scripts/load-test.ts`
- Load test results documented in `docs/operations/performance-baseline.md`
- Monitoring alerts configured and documented

RISK: Low (observability only; no behavior changes)

``

---

## Phase 10 Complete - Production Ready

**Achievement**: System production-hardened with monitoring, rate limiting, and security verified

**Critical Validation**:

- ✅ All providers use `TenantAwareDBClient` — zero `DBProvider` leaks (ESLint enforced)
- ✅ Connection pool sized and monitored; health endpoint returns real-time stats
- ✅ Rate limiting prevents invitation and API key abuse
- ✅ Audit logs queryable by business owners for compliance
- ✅ Security hardening checklist 100% complete
- ✅ Performance baselines established; SLOs documented and monitored

---

---

## Summary

This prompt plan provides a step-by-step implementation guide for the Auth0-based authentication
system. Key principles:

1. **Self-Contained Steps**: Each prompt is complete and leaves the server stable and operative
2. **Zero-Downtime Migration**: Frontend Auth0 UI deployed BEFORE backend switch ensures users
   always have login capability
3. **Incremental Progress**: Build → Test → Validate → Deploy → Monitor
4. **Safety First**: Parallel testing, feature flags, rollback plans at every stage
5. **E2E Operability**: System fully functional after each prompt - no half-working states
6. **Documentation**: Comprehensive docs for team handoff

**Migration Strategy Summary**:

- **Phase 1**: Database schema (business_users, roles, invitations, api_keys, audit_logs)
  - E2E State: New tables created; existing functionality unchanged
- **Phase 2**: Core providers (DBProvider, TenantAwareDBClient, AuthContextProvider preparatory
  work)
  - E2E State: New providers exist but unused; existing auth fully functional
- **Phase 3**: Row-Level Security (RLS policies on all tenant tables)
  - E2E State: RLS enforced; multi-tenant isolation secured; queries performance-tested
- **Phase 4**: Auth0 Integration (CRITICAL SEQUENCING)
  - **Step 4.1-4.5**: Environment config, Auth0 setup, parallel testing, test users
  - **Step 4.6**: **Frontend Auth0 UI deployed FIRST** (dual-auth: legacy + Auth0)
  - **Step 4.7**: **Backend switches to Auth0** AFTER frontend validated
  - **Step 4.8-4.10**: Provider migration, AdminContext switch, context cleanup
  - E2E State: Zero downtime - users always have Auth0 login before backend requires it
- **Phase 5**: Cleanup (remove old auth code, temporary test infrastructure, audit legacy tables)
  - E2E State: Codebase clean; Auth0-only authentication; production-ready
- **Phases 6-10**: Additional features (authorization, invitations, API keys, frontend enhancements,
  production hardening)
  - E2E State: Each feature additive; system remains operative throughout

**Critical Zero-Downtime Sequencing**:

⚠️ **NEVER switch backend to Auth0 (Step 4.7) before deploying frontend Auth0 UI (Step 4.6)**

1. ✅ Deploy frontend with Auth0 SDK and dual-auth UI (Step 4.6)
2. ✅ Validate users can log in via Auth0 in production
3. ✅ Monitor frontend for 24 hours
4. ✅ THEN switch backend to Auth0-only (Step 4.7)

Result: Users always have Auth0 login capability before backend requires it - **no lockout window**.

Follow prompts sequentially, review code before proceeding, and run tests after each step. Good
luck! 🚀
