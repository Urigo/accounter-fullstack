import type { ReactElement } from 'react';
import { SquareTerminal } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { ACCESS_LABELS } from '../../../helpers/access-labels.js';
import { useMyMemberships } from '../../../hooks/use-my-memberships.js';
import { useRevokeAccessToken } from '../../../hooks/use-revoke-access-token.js';
import { useSessionViewer } from '../../../hooks/use-viewer.js';
import { t, tc } from '../../../i18n/index.js';
import type { AccessTokensCard_account$key } from '../../../relay/__generated__/AccessTokensCard_account.graphql.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import { Button } from '../../ui/button.js';
import { AccountCard, AccountList, AccountRow, showDay, showLastUse } from './account-card.js';
import { CreateAccessTokenDialog } from './create-access-token-dialog.js';

const accountFragment = graphql`
  fragment AccessTokensCard_account on MyAccount {
    accessTokens {
      id
      name
      hint
      access
      businessIds
      expiresAt
      lastUsedAt
    }
  }
`;

/** Tokens the person made for their own programs, which act as them. */
export function AccessTokensCard({
  account,
}: {
  account: AccessTokensCard_account$key;
}): ReactElement {
  const { accessTokens } = useFragment(accountFragment, account);
  const { viewer } = useSessionViewer();
  const { memberships } = useMyMemberships();
  const { revokeAccessToken, fetching } = useRevokeAccessToken();
  // A token works in the businesses of whoever made it. Somebody in none can only revoke theirs.
  const isInNoBusiness = !!viewer && viewer.status !== 'ACTIVE';

  const businessNames = (businessIds: readonly string[]): string =>
    businessIds
      .map(id => memberships.find(({ businessId }) => businessId === id)?.businessName ?? id)
      .join(', ');

  return (
    <AccountCard
      title={t('Access tokens')}
      description={t(
        'For your own programs and scripts, which then work in Accounter as you. Keep a token as safe as a password.',
      )}
      action={isInNoBusiness ? undefined : <CreateAccessTokenDialog memberships={memberships} />}
    >
      {accessTokens.length ? (
        <AccountList>
          {accessTokens.map(({ id, name, hint, access, businessIds, expiresAt, lastUsedAt }) => (
            <AccountRow
              key={id}
              icon={<SquareTerminal />}
              title={<bdi>{name}</bdi>}
              mark={
                <code dir="ltr" className="text-xs font-normal text-muted-foreground">
                  …{hint}
                </code>
              }
              facts={[
                ACCESS_LABELS[access],
                businessIds ? businessNames(businessIds) : t('All your businesses'),
                new Date(expiresAt) < new Date() ? (
                  <span className="text-destructive">
                    {t('Expired {date}', { date: showDay(expiresAt) })}
                  </span>
                ) : (
                  t('Expires {date}', { date: showDay(expiresAt) })
                ),
                showLastUse(lastUsedAt),
              ]}
            >
              <ConfirmationModal
                title={t(
                  'Revoke "{name}"? This cannot be undone and any client using it will lose access.',
                  { name },
                )}
                labels={{ confirm: tc('access', 'Revoke'), cancel: t('Cancel') }}
                onConfirm={() => void revokeAccessToken(id)}
              >
                <Button variant="outline" size="sm" disabled={fetching}>
                  {tc('access', 'Revoke')}
                </Button>
              </ConfirmationModal>
            </AccountRow>
          ))}
        </AccountList>
      ) : (
        <p className="text-sm text-muted-foreground">{t('No tokens yet.')}</p>
      )}
    </AccountCard>
  );
}
