import { t } from '../../../i18n/index.js';
import type { SecondStepKind } from '../../../relay/__generated__/SessionsCard_account.graphql.js';
import type { SignInMethodKind } from '../../../relay/__generated__/SignInMethodsCard_account.graphql.js';

/** What each way of signing in is called. */
export const SIGN_IN_METHOD_NAMES: Record<SignInMethodKind, string> = {
  GOOGLE: 'Google',
  EMAIL: t('Email link'),
  PASSKEY: t('Passkey'),
  AUTH0: t('The login you had before'),
};

/** What someone showed after that. */
export const SECOND_STEP_NAMES: Record<SecondStepKind, string> = {
  AUTHENTICATOR_APP: t('Authenticator app'),
  RECOVERY_CODE: t('Recovery code'),
};
