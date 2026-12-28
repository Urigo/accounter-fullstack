import type { ReactElement } from 'react';
import { Bot } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { ACCESS_LABELS } from '../../../helpers/access-labels.js';
import { useDisconnectApp } from '../../../hooks/use-disconnect-app.js';
import { t } from '../../../i18n/index.js';
import type { ConnectedAppsCard_account$key } from '../../../relay/__generated__/ConnectedAppsCard_account.graphql.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import { Button } from '../../ui/button.js';
import { AccountCard, AccountList, AccountRow, showDay, showLastUse } from './account-card.js';

const accountFragment = graphql`
  fragment ConnectedAppsCard_account on MyAccount {
    connectedApps {
      id
      name
      address
      access
      connectedAt
      lastUsedAt
      expiresAt
    }
  }
`;

/** The AI assistants and other apps that the person let work in their books. */
export function ConnectedAppsCard({
  account,
}: {
  account: ConnectedAppsCard_account$key;
}): ReactElement {
  const { connectedApps } = useFragment(accountFragment, account);
  const { disconnectApp, fetching } = useDisconnectApp();

  return (
    <AccountCard
      title={t('Connected apps')}
      description={t('AI assistants and other apps that you allowed to work in your books.')}
    >
      {connectedApps.length ? (
        <AccountList>
          {connectedApps.map(
            ({ id, name, address, access, connectedAt, lastUsedAt, expiresAt }) => {
              const app = address ?? t('A program on your computer');
              return (
                <AccountRow
                  key={id}
                  icon={<Bot />}
                  title={<bdi className="break-words">{app}</bdi>}
                  facts={[
                    ACCESS_LABELS[access],
                    // An app picks its own name, and nobody checks it.
                    name ? t('Calls itself “{name}”', { name }) : null,
                    t('Connected {date}', { date: showDay(connectedAt) }),
                    showLastUse(lastUsedAt),
                    t('Asks you again after {date}', { date: showDay(expiresAt) }),
                  ]}
                >
                  <ConfirmationModal
                    title={t('Disconnect "{name}"?', { name: app })}
                    description={t('It loses access to your books at once.')}
                    labels={{ confirm: t('Disconnect'), cancel: t('Cancel') }}
                    onConfirm={() => void disconnectApp(id)}
                  >
                    <Button variant="outline" size="sm" disabled={fetching}>
                      {t('Disconnect')}
                    </Button>
                  </ConfirmationModal>
                </AccountRow>
              );
            },
          )}
        </AccountList>
      ) : (
        <p className="text-sm text-muted-foreground">{t('No app is connected.')}</p>
      )}
    </AccountCard>
  );
}
