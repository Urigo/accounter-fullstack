import type { Injector } from 'graphql-modules';
import { AccessTokensProvider } from '../modules/auth/providers/access-tokens.provider.js';
import { AuthFlowsProvider } from '../modules/auth/providers/auth-flows.provider.js';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import { OAuthRecordsProvider } from '../modules/auth/providers/oauth-records.provider.js';
import { UserSessionsProvider } from '../modules/auth/providers/user-sessions.provider.js';

/** Deletes what signing in leaves behind once it expired or ended. */
export async function cleanUpSignInData(injector: Pick<Injector, 'get'>): Promise<void> {
  await injector.get(AuthFlowsProvider).deleteExpired();
  await injector.get(AuthRateLimitsProvider).deleteOld();
  await injector.get(UserSessionsProvider).deleteEnded();
  await injector.get(AccessTokensProvider).deleteEnded();
  await injector.get(OAuthRecordsProvider).deleteExpired();
}
