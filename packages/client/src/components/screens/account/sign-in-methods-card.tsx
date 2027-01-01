import { useState, type ReactElement, type ReactNode } from 'react';
import { History, KeyRound, Mail, Pencil } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useLocation } from 'react-router';
import { useRemoveSignInMethod } from '../../../hooks/use-remove-sign-in-method.js';
import { t } from '../../../i18n/index.js';
import type {
  SignInMethodKind,
  SignInMethodsCard_account$key,
} from '../../../relay/__generated__/SignInMethodsCard_account.graphql.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import { GoogleMark } from '../../sign-in/google-mark.js';
import { Button } from '../../ui/button.js';
import {
  AccountCard,
  AccountList,
  AccountRow,
  Refusal,
  showDay,
  showLastUse,
} from './account-card.js';
import { AddSignInMethod } from './add-sign-in-method.js';
import { RenamePasskeyDialog } from './rename-passkey-dialog.js';
import { SIGN_IN_METHOD_NAMES } from './sign-in-method-names.js';

const accountFragment = graphql`
  fragment SignInMethodsCard_account on MyAccount {
    signInMethods {
      id
      kind
      label
      addedAt
      lastUsedAt
    }
    ...AddSignInMethod_account
  }
`;

const ICONS: Record<SignInMethodKind, ReactNode> = {
  GOOGLE: <GoogleMark />,
  EMAIL: <Mail />,
  PASSKEY: <KeyRound />,
  AUTH0: <History />,
};

export function SignInMethodsCard({
  account: accountKey,
  onAdded,
}: {
  account: SignInMethodsCard_account$key;
  /** A way in was added on this page, by a request the store does not learn from. */
  onAdded: () => void;
}): ReactElement {
  const account = useFragment(accountFragment, accountKey);
  const { signInMethods } = account;
  const { removeSignInMethod, fetching } = useRemoveSignInMethod();
  // Adding one with Google leaves the page, and a failure comes back in the address.
  const { search } = useLocation();
  const [refusal, setRefusal] = useState(() => new URLSearchParams(search).get('error'));

  const remove = async (id: string): Promise<void> => {
    setRefusal(null);
    const result = await removeSignInMethod(id);
    if (result && result !== 'DONE') {
      setRefusal(result);
    }
  };

  return (
    <AccountCard
      title={t('Ways to sign in')}
      description={t(
        'Each of these opens your account. Keep at least two, so that losing one does not lock you out.',
      )}
    >
      <Refusal code={refusal} />
      <AccountList>
        {signInMethods.map(({ id, kind, label, addedAt, lastUsedAt }) => (
          <AccountRow
            key={id}
            icon={ICONS[kind]}
            title={<bdi>{label}</bdi>}
            facts={[
              SIGN_IN_METHOD_NAMES[kind],
              t('Added {date}', { date: showDay(addedAt) }),
              showLastUse(lastUsedAt),
            ]}
          >
            {kind === 'PASSKEY' ? (
              <RenamePasskeyDialog id={id} name={label}>
                <Button variant="outline" size="sm">
                  <Pencil className="size-4" />
                  {t('Rename')}
                </Button>
              </RenamePasskeyDialog>
            ) : null}
            {signInMethods.length > 1 ? (
              <ConfirmationModal
                title={t('Remove "{name}"?', { name: label })}
                description={t(
                  'It will no longer sign in to your account, and you will be signed out everywhere else.',
                )}
                labels={{ confirm: t('Remove'), cancel: t('Cancel') }}
                onConfirm={() => void remove(id)}
              >
                <Button variant="outline" size="sm" disabled={fetching}>
                  {t('Remove')}
                </Button>
              </ConfirmationModal>
            ) : null}
          </AccountRow>
        ))}
      </AccountList>
      <AddSignInMethod account={account} onAdded={onAdded} />
    </AccountCard>
  );
}
