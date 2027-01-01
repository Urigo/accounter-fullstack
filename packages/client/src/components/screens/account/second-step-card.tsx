import { useState, type ReactElement } from 'react';
import { LifeBuoy, Smartphone } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useRemoveAuthenticatorApp } from '../../../hooks/use-remove-authenticator-app.js';
import { t } from '../../../i18n/index.js';
import type { SecondStepCard_account$key } from '../../../relay/__generated__/SecondStepCard_account.graphql.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import { Button } from '../../ui/button.js';
import {
  AccountCard,
  AccountList,
  AccountRow,
  Refusal,
  showDay,
  showLastUse,
} from './account-card.js';
import { AuthenticatorAppDialog } from './authenticator-app-dialog.js';
import { NewRecoveryCodesDialog } from './recovery-codes.js';

const accountFragment = graphql`
  fragment SecondStepCard_account on MyAccount {
    secondStepRequiredFrom
    signInMethods {
      id
      kind
    }
    authenticatorApp {
      addedAt
      lastUsedAt
    }
    recoveryCodesLeft
  }
`;

/** What signing in takes besides a login, once the person has set it up. */
export function SecondStepCard({
  account,
  onAdded,
}: {
  account: SecondStepCard_account$key;
  /** An app was added on this page, by a request the store does not learn from. */
  onAdded: () => void;
}): ReactElement {
  const {
    authenticatorApp: app,
    recoveryCodesLeft,
    secondStepRequiredFrom: requiredFrom,
    signInMethods,
  } = useFragment(accountFragment, account);
  const hasPasskey = signInMethods.some(({ kind }) => kind === 'PASSKEY');
  // For a passkey alone, only where everybody needs a second step: a login is enough elsewhere.
  const takesRecoveryCodes = !!app || (hasPasskey && !!requiredFrom);
  const { removeAuthenticatorApp, fetching } = useRemoveAuthenticatorApp();
  const [refusal, setRefusal] = useState<string | null>(null);

  const remove = async (): Promise<void> => {
    setRefusal(null);
    const result = await removeAuthenticatorApp();
    if (result && result !== 'DONE') {
      setRefusal(result);
    }
  };

  return (
    <AccountCard title={t('Two-step sign-in')} description={describe(requiredFrom)}>
      <Refusal code={refusal} />
      {app ? null : (
        <AuthenticatorAppDialog onAdded={onAdded}>
          <Button variant="outline">
            <Smartphone />
            {t('Set up an authenticator app')}
          </Button>
        </AuthenticatorAppDialog>
      )}
      {takesRecoveryCodes ? (
        <AccountList>
          {app ? (
            <AccountRow
              icon={<Smartphone />}
              title={t('Authenticator app')}
              facts={[
                t('Added {date}', { date: showDay(app.addedAt) }),
                showLastUse(app.lastUsedAt),
              ]}
            >
              <AuthenticatorAppDialog onAdded={onAdded}>
                <Button variant="outline" size="sm">
                  {t('Replace')}
                </Button>
              </AuthenticatorAppDialog>
              <ConfirmationModal
                title={t('Remove the authenticator app?')}
                description={
                  requiredFrom
                    ? t('Its codes will no longer sign you in.')
                    : t(
                        'Google or an emailed link is then enough to sign in to your account. Your recovery codes stop working.',
                      )
                }
                labels={{ confirm: t('Remove'), cancel: t('Cancel') }}
                onConfirm={() => void remove()}
              >
                <Button variant="outline" size="sm" disabled={fetching}>
                  {t('Remove')}
                </Button>
              </ConfirmationModal>
            </AccountRow>
          ) : null}
          <AccountRow
            icon={<LifeBuoy />}
            title={t('Recovery codes')}
            facts={[countCodes(recoveryCodesLeft)]}
          >
            <NewRecoveryCodesDialog />
          </AccountRow>
        </AccountList>
      ) : null}
    </AccountCard>
  );
}

function describe(requiredFrom: string | null | undefined): string {
  if (!requiredFrom) {
    return t(
      'With an authenticator app, signing in with Google or an emailed link also takes a code from your phone. A passkey needs no code: it is two steps in one.',
    );
  }
  return new Date(requiredFrom).getTime() > Date.now()
    ? t(
        'From {date}, everybody signs in with a passkey, or with Google or an emailed link and a code from an authenticator app. Set up at least one of the two before.',
        { date: showDay(requiredFrom) },
      )
    : t(
        'Everybody signs in with a passkey, or with Google or an emailed link and a code from an authenticator app. It is best to have both, in case you lose one.',
      );
}

function countCodes(left: number): string {
  if (left === 0) {
    return t('You have none. Make some, for when you lose your phone or passkey.');
  }
  return left === 1 ? t('1 code left') : t('{count} codes left', { count: left });
}
