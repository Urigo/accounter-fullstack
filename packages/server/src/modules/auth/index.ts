import { createModule } from 'graphql-modules';
import { AcceptInvitationsProvider } from './providers/accept-invitations.provider.js';
import { AccessTokensProvider } from './providers/access-tokens.provider.js';
import { ApiKeysProvider } from './providers/api-keys.provider.js';
import { AuthFlowsProvider } from './providers/auth-flows.provider.js';
import { AuthRateLimitsProvider } from './providers/auth-rate-limits.provider.js';
import { Auth0ManagementProvider } from './providers/auth0-management.provider.js';
import { AuthorizationProvider } from './providers/authorization.provider.js';
import { BusinessUsersProvider } from './providers/business-users.provider.js';
import { ConnectedAppsProvider } from './providers/connected-apps.provider.js';
import { EmailProvider } from './providers/email.provider.js';
import { GoogleSignInProvider } from './providers/google-sign-in.provider.js';
import { InvitationDeliveryProvider } from './providers/invitation-delivery.provider.js';
import { InvitationsProvider } from './providers/invitations.provider.js';
import { McpTokensProvider } from './providers/mcp-tokens.provider.js';
import { MyAccountProvider } from './providers/my-account.provider.js';
import { OAuthRecordsProvider } from './providers/oauth-records.provider.js';
import { OAuthSigningKeysProvider } from './providers/oauth-signing-keys.provider.js';
import { PasskeysProvider } from './providers/passkeys.provider.js';
import { PendingInvitationsProvider } from './providers/pending-invitations.provider.js';
import { ScopeProvider } from './providers/scope.provider.js';
import { SignInProvider } from './providers/sign-in.provider.js';
import { SuperAdminProvider } from './providers/super-admin.provider.js';
import { UserAccountsProvider } from './providers/user-accounts.provider.js';
import { UserSessionsProvider } from './providers/user-sessions.provider.js';
import { accountResolvers } from './resolvers/account.resolver.js';
import { apiKeysResolvers } from './resolvers/api-keys.resolver.js';
import { businessUsersResolvers } from './resolvers/business-users.resolver.js';
import { invitationsResolvers } from './resolvers/invitations.resolver.js';
import { membershipsResolvers } from './resolvers/memberships.resolver.js';
import account from './typeDefs/account.graphql.js';
import auth from './typeDefs/auth.graphql.js';

const __dirname = import.meta.dirname;

export const authModule = createModule({
  id: 'auth',
  dirname: __dirname,
  typeDefs: [auth, account],
  resolvers: [
    accountResolvers,
    invitationsResolvers,
    apiKeysResolvers,
    businessUsersResolvers,
    membershipsResolvers,
  ],
  providers: () => [
    AcceptInvitationsProvider,
    AccessTokensProvider,
    Auth0ManagementProvider,
    AuthFlowsProvider,
    AuthRateLimitsProvider,
    // AuthContextProvider is added in the root module to avoid circular dependency
    AuthorizationProvider,
    ApiKeysProvider,
    BusinessUsersProvider,
    ConnectedAppsProvider,
    EmailProvider,
    GoogleSignInProvider,
    InvitationDeliveryProvider,
    InvitationsProvider,
    McpTokensProvider,
    MyAccountProvider,
    OAuthRecordsProvider,
    OAuthSigningKeysProvider,
    PasskeysProvider,
    PendingInvitationsProvider,
    ScopeProvider,
    SignInProvider,
    SuperAdminProvider,
    UserAccountsProvider,
    UserSessionsProvider,
  ],
});

export * from './directives/auth-directives.js';
