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
  const { authenticatorApp: app, recoveryCodesLeft } = useFragment(accountFragment, account);
  const { removeAuthenticatorApp, fetching } = useRemoveAuthenticatorApp();
  const [refusal, setRefusal] = useState<'REAUTH_REQUIRED' | null>(null);

  const remove = async (): Promise<void> => {
    setRefusal(null);
    if ((await removeAuthenticatorApp()) === 'REAUTH_REQUIRED') {
      setRefusal('REAUTH_REQUIRED');
    }
  };

  return (
    <AccountCard
      title={t('Two-step sign-in')}
      description={t(
        'With an authenticator app, signing in with Google or an emailed link also takes a code from your phone. A passkey needs no code: it is two steps in one.',
      )}
    >
      <Refusal code={refusal} />
      {app ? (
        <AccountList>
          <AccountRow
            icon={<Smartphone />}
            title={t('Authenticator app')}
            facts={[t('Added {date}', { date: showDay(app.addedAt) }), showLastUse(app.lastUsedAt)]}
          >
            <AuthenticatorAppDialog onAdded={onAdded}>
              <Button variant="outline" size="sm">
                {t('Replace')}
              </Button>
            </AuthenticatorAppDialog>
            <ConfirmationModal
              title={t('Remove the authenticator app?')}
              description={t(
                'Google or an emailed link is then enough to sign in to your account. Your recovery codes stop working.',
              )}
              labels={{ confirm: t('Remove'), cancel: t('Cancel') }}
              onConfirm={() => void remove()}
            >
              <Button variant="outline" size="sm" disabled={fetching}>
                {t('Remove')}
              </Button>
            </ConfirmationModal>
          </AccountRow>
          <AccountRow
            icon={<LifeBuoy />}
            title={t('Recovery codes')}
            facts={[
              recoveryCodesLeft === 1
                ? t('1 code left')
                : t('{count} codes left', { count: recoveryCodesLeft }),
            ]}
          >
            <NewRecoveryCodesDialog />
          </AccountRow>
        </AccountList>
      ) : (
        <AuthenticatorAppDialog onAdded={onAdded}>
          <Button variant="outline">
            <Smartphone />
            {t('Set up an authenticator app')}
          </Button>
        </AuthenticatorAppDialog>
      )}
    </AccountCard>
  );
}
